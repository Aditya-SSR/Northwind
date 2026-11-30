import * as THREE from "three";

/**
 * Vapor contrail.
 *
 *   const trail = createContrail({ emitters: [new THREE.Vector3(0.5, 0.1, -5), new THREE.Vector3(-0.5, 0.1, -5)] });
 *   scene.add(trail.root);                 // the SCENE, not the vehicle
 *   trail.setIntensity(0..1);
 *   trail.update(dt, vehicle);             // every frame, after the vehicle moved
 *   trail.dispose();
 *
 * One ring buffer per emitter records world positions spaced by DISTANCE (so
 * trail quality is independent of frame rate). Each frame the ring is copied
 * (newest first) into one indexed camera-facing ribbon (2 verts/point). The
 * vertex shader billboards each point about its tangent (cross(tangent, view),
 * which also gives the correct converging silhouette when seen end-on); the
 * fragment shader builds a billowy, noise-eroded, sun-lit vapor density from
 * absolute travel distance (anchored in world space, so the pattern does not
 * slide as the vehicle moves) and the point's age (so the cloud keeps churning
 * and fading after it is left behind). A small additive glow marks the hot
 * afterburner core at each emitter.
 */

const VERT = /* glsl */ `
  attribute vec3 aTan;
  attribute float aSide;
  attribute vec4 aInfo;   // x travel distance s, y age 0..1, z intensity, w tail fade
  uniform float uR0, uRMax, uHeadS, uMinW, uSeed;
  varying float vY, vS, vA, vI, vTail, vDist, vRad, vHeadD;
  varying vec3 vRight, vToCam, vTan;
  void main(){
    float s = aInfo.x;
    float a = aInfo.y;
    float I = aInfo.z;
    // slow lateral meander + width undulation grow with age (turbulent mixing)
    vec3 meander = vec3(sin(s * 0.11 + uSeed), sin(s * 0.14 + uSeed * 1.7 + 2.1), sin(s * 0.09 + uSeed * 0.6 + 4.3)) * (0.55 * a * a);
    float und = 0.88 + 0.24 * sin(s * 0.23 + uSeed * 2.3) * a + 0.1 * sin(s * 0.61 + uSeed) * a;
    float grow = pow(clamp(a, 0.0, 1.0), 0.78);
    float rad = (uR0 + uRMax * grow) * (0.45 + 0.55 * I) * und;
    vec3 center = position + meander * (uR0 + uRMax * grow);

    vec3 toCam = cameraPosition - center;
    float dist = max(length(toCam), 1e-3);
    vec3 v = toCam / dist;
    vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 c = cross(aTan, v);
    vec3 r = normalize(c + camRight * 0.02);
    rad = max(rad, dist * uMinW);
    vec3 wp = center + r * aSide * rad;
    vY = aSide; vS = s; vA = a; vI = I; vTail = aInfo.w;
    vDist = dist; vRad = rad; vHeadD = max(uHeadS - s, 0.0);
    vRight = r; vToCam = v; vTan = aTan;
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime, uSeed, uOpacity;
  uniform vec3 uSun;
  uniform vec3 uShade, uLit;
  varying float vY, vS, vA, vI, vTail, vDist, vRad, vHeadD;
  varying vec3 vRight, vToCam, vTan;

  float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vn(vec3 x){
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  // puffy "cauliflower" fbm: creased octaves give distinct billow lobes
  float puff(vec3 p){
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 3; i++){ float n = vn(p); s += a * mix(n, 1.0 - abs(2.0 * n - 1.0), 0.55); p = p * 2.07 + 3.1; a *= 0.5; }
    return s / 0.875;
  }

  void main(){
    float y = vY;
    float a = clamp(vA, 0.0, 1.0);

    // world-anchored noise domain: travel distance, lateral metres, age (slow churn)
    vec3 q = vec3(vS * 0.30, y * vRad * 0.85, a * 1.8 + uSeed);
    float n = puff(q);

    // cheap self-shadowing: sample the density a step toward the sun, in trail space
    float e = 0.45 + 0.25 * vRad;
    vec3 ld = vec3(dot(uSun, vTan) * 0.30, dot(uSun, vRight) * 0.85, 0.0) * e;
    float nl = puff(q + ld);
    float shadow = nl - n;                       // >0: more vapour between here and the sun

    float fine = vn(q * vec3(4.3, 4.3, 2.0) + 7.7);
    // wind-shear streaks: long along the trail, tight across it
    float streak = vn(vec3(vS * 0.07, y * vRad * 2.2, a * 0.8 + uSeed + 21.0));
    float cloud = n * 0.58 + fine * 0.2 + streak * 0.22;

    // eroded soft tube profile: clean when young, ragged and patchy when old
    float prof = 1.0 - abs(y);
    float k = 0.42 + 0.9 * a;
    float lobe = vn(vec3(vS * 0.11, y * vRad * 0.32, a * 0.9 + uSeed + 9.0));
    float edge = pow(prof, 0.9) * 1.25 - (1.0 - cloud) * k - (0.5 - lobe) * (0.25 + 0.7 * a);
    float dens = smoothstep(0.0, 0.5 + 0.2 * a, edge);
    float thick = clamp(dens * (0.45 + 0.9 * cloud), 0.0, 1.0);

    float life = 1.0 - smoothstep(0.42, 1.0, a);
    float headIn = smoothstep(0.0, 1.3, vHeadD);
    float camFade = smoothstep(0.5, 5.0, vDist);
    float young = 1.0 - smoothstep(0.0, 0.25, a);
    float body = mix(0.34 + 0.7 * smoothstep(0.25, 0.75, cloud), 0.92, young * 0.8);
    float alpha = dens * body * life * vTail * headIn * camFade * vI * uOpacity;
    alpha = min(alpha, 0.96);

    // lighting: spherical normal across the tube + noise self-shadow
    float zb = sqrt(max(1.0 - y * y, 0.0));
    vec3 N = normalize(vRight * y + vToCam * zb);
    float gl = smoothstep(-0.55, 0.85, dot(N, uSun));
    float lit = clamp(gl * 0.55 + (0.58 - shadow * 5.0) * 0.5, 0.0, 1.0);
    lit = mix(lit, 1.0, (1.0 - thick) * 0.35);   // thin vapour is translucent: sun passes through
    vec3 col = mix(uShade, uLit, lit);
    col *= 1.0 - 0.30 * thick * (1.0 - lit) * (0.4 + 0.6 * a);
    // forward-scatter silver lining on thin lit edges
    col += uLit * 0.22 * lit * (1.0 - thick) * dens;
    col *= mix(1.0, 0.86 + 0.28 * fine, a);

    // hot, thin, bright start near the nozzle
    float hot = exp(-vHeadD / 2.4) * vI;
    vec3 emis = (vec3(1.0, 0.70, 0.40) * hot * hot * 1.7 + vec3(1.0, 0.96, 0.9) * hot * 0.6) * dens * headIn * uOpacity;

    gl_FragColor = vec4(col * alpha + emis, alpha);
    #include <colorspace_fragment>
  }
`;

const GLOW_VERT = /* glsl */ `
  attribute vec2 aCorner;
  uniform float uSize;
  varying vec2 vC;
  void main(){
    vC = aCorner;
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    vec3 wp = position + (right * aCorner.x + up * aCorner.y) * uSize;
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }
`;
const GLOW_FRAG = /* glsl */ `
  precision highp float;
  uniform float uI, uTime;
  varying vec2 vC;
  void main(){
    float r = length(vC);
    if (r > 1.0) discard;
    float g = pow(1.0 - r, 2.6);
    float flick = 1.0 + 0.08 * sin(uTime * 53.0) + 0.05 * sin(uTime * 97.0 + 1.7);
    vec3 col = mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.88, 0.7), g * g);
    gl_FragColor = vec4(col * g * uI * 1.6 * flick, 0.0);
    #include <colorspace_fragment>
  }
`;

export function createContrail({ emitters, spacing = 0.7, points = 260, life = 5, r0 = 0.16, rMax = 2.6, sun, opacity = 1, glow = 1 } = {}) {
  const ems = (emitters && emitters.length ? emitters : [new THREE.Vector3()]).map((v) => v.clone());
  const E = ems.length;
  const N = Math.max(8, Math.min(points, 2000));
  const NP = N + 1; // + live head point
  const VCOUNT = NP * 2;

  const root = new THREE.Group();
  root.name = "contrail";

  const sunDir = new THREE.Vector3(0.5, 0.6, 0.62).normalize();
  if (sun) sunDir.copy(sun).normalize();

  // shared static index + side attribute
  const index = new Uint16Array((NP - 1) * 6);
  for (let i = 0; i < NP - 1; i++) {
    const a = i * 2;
    index.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6);
  }
  const side = new Float32Array(VCOUNT);
  for (let i = 0; i < NP; i++) {
    side[i * 2] = -1;
    side[i * 2 + 1] = 1;
  }

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: 0 },
      uOpacity: { value: opacity },
      uSun: { value: sunDir },
      uShade: { value: new THREE.Vector3(0.34, 0.44, 0.70) },
      uLit: { value: new THREE.Vector3(1.08, 0.99, 0.88) },
      uR0: { value: r0 },
      uRMax: { value: rMax },
      uHeadS: { value: 0 },
      uMinW: { value: 0.0016 },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, // premultiplied
    blendDst: THREE.OneMinusSrcAlphaFactor,
    toneMapped: false,
  });

  const trails = [];
  for (let e = 0; e < E; e++) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(VCOUNT * 3);
    const tan = new Float32Array(VCOUNT * 3);
    const info = new Float32Array(VCOUNT * 4);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aTan", new THREE.BufferAttribute(tan, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aInfo", new THREE.BufferAttribute(info, 4).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute("aSide", new THREE.BufferAttribute(side, 1));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    const mat = material.clone();
    mat.uniforms = THREE.UniformsUtils.clone(material.uniforms);
    mat.uniforms.uSun.value = sunDir; // shared
    mat.uniforms.uSeed.value = e * 37.31 + 5.7;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    root.add(mesh);
    trails.push({
      geo, mat, mesh, pos, tan, info,
      rp: new Float32Array(N * 3), // ring positions
      rb: new Float32Array(N), // born time
      rs: new Float32Array(N), // travel distance
      ri: new Float32Array(N), // intensity
      head: -1,
      count: 0,
      last: new THREE.Vector3(),
      lastT: 0,
      travel: 0,
      init: false,
      cur: new THREE.Vector3(),
      // scratch (ordered)
      op: new Float32Array(NP * 3),
      oa: new Float32Array(NP),
      os: new Float32Array(NP),
      oi: new Float32Array(NP),
    });
  }

  // afterburner core glow (one mesh, a quad per emitter)
  const gGeo = new THREE.BufferGeometry();
  const gPos = new Float32Array(E * 4 * 3);
  const gCorner = new Float32Array(E * 4 * 2);
  const gIdx = new Uint16Array(E * 6);
  const corners = [-1, -1, 1, -1, -1, 1, 1, 1];
  for (let e = 0; e < E; e++) {
    gCorner.set(corners, e * 8);
    const o = e * 4;
    gIdx.set([o, o + 1, o + 2, o + 1, o + 3, o + 2], e * 6);
  }
  gGeo.setAttribute("position", new THREE.BufferAttribute(gPos, 3).setUsage(THREE.DynamicDrawUsage));
  gGeo.setAttribute("aCorner", new THREE.BufferAttribute(gCorner, 2));
  gGeo.setIndex(new THREE.BufferAttribute(gIdx, 1));
  const gMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uI: { value: 0 }, uSize: { value: 0.9 } },
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
  });
  const gMesh = new THREE.Mesh(gGeo, gMat);
  gMesh.frustumCulled = false;
  gMesh.renderOrder = 6;
  root.add(gMesh);

  let intensity = 0;
  let time = 0;
  const tmp = new THREE.Vector3();
  const prevTan = new THREE.Vector3(0, 0, 1);

  function push(t, x, y, z, born, travel, inten) {
    t.head = (t.head + 1) % N;
    const i = t.head;
    t.rp[i * 3] = x;
    t.rp[i * 3 + 1] = y;
    t.rp[i * 3 + 2] = z;
    t.rb[i] = born;
    t.rs[i] = travel;
    t.ri[i] = inten;
    if (t.count < N) t.count++;
  }

  function rebuild(t, e) {
    const { op, oa, os, oi } = t;
    // ordered: 0 = live head, 1.. = ring newest -> oldest
    const hd = t.cur.distanceTo(t.last);
    op[0] = t.cur.x;
    op[1] = t.cur.y;
    op[2] = t.cur.z;
    oa[0] = 0;
    os[0] = t.travel + hd;
    oi[0] = intensity;
    let n = 1;
    for (let j = 0; j < t.count; j++) {
      const idx = (t.head - j + N) % N;
      const age = time - t.rb[idx];
      if (age > life * 1.02) break;
      op[n * 3] = t.rp[idx * 3];
      op[n * 3 + 1] = t.rp[idx * 3 + 1];
      op[n * 3 + 2] = t.rp[idx * 3 + 2];
      oa[n] = age;
      os[n] = t.rs[idx];
      oi[n] = t.ri[idx];
      n++;
    }
    const { pos, tan, info } = t;
    for (let k = 0; k < n; k++) {
      const a = Math.max(k - 2, 0);
      const b = Math.min(k + 2, n - 1);
      const lo = Math.max(k - 1, 0);
      const hi = Math.min(k + 1, n - 1);
      // smoothed tangent (newer minus older); widen the stencil when points are tight
      let dx = op[lo * 3] - op[hi * 3] + 0.5 * (op[a * 3] - op[b * 3]);
      let dy = op[lo * 3 + 1] - op[hi * 3 + 1] + 0.5 * (op[a * 3 + 1] - op[b * 3 + 1]);
      let dz = op[lo * 3 + 2] - op[hi * 3 + 2] + 0.5 * (op[a * 3 + 2] - op[b * 3 + 2]);
      const l = Math.hypot(dx, dy, dz);
      if (l > 1e-5) {
        dx /= l;
        dy /= l;
        dz /= l;
        prevTan.set(dx, dy, dz);
      } else {
        dx = prevTan.x;
        dy = prevTan.y;
        dz = prevTan.z;
      }
      const ageN = Math.min(oa[k] / life, 1);
      const tail = 1 - smooth(0.8, 1.0, k / NP);
      const px = op[k * 3];
      const py = op[k * 3 + 1];
      const pz = op[k * 3 + 2];
      for (let s = 0; s < 2; s++) {
        const v = k * 2 + s;
        pos[v * 3] = px;
        pos[v * 3 + 1] = py;
        pos[v * 3 + 2] = pz;
        tan[v * 3] = dx;
        tan[v * 3 + 1] = dy;
        tan[v * 3 + 2] = dz;
        info[v * 4] = os[k];
        info[v * 4 + 1] = ageN;
        info[v * 4 + 2] = oi[k];
        info[v * 4 + 3] = tail;
      }
    }
    t.geo.setDrawRange(0, Math.max(0, (n - 1) * 6));
    t.geo.attributes.position.needsUpdate = true;
    t.geo.attributes.aTan.needsUpdate = true;
    t.geo.attributes.aInfo.needsUpdate = true;
    t.mat.uniforms.uHeadS.value = os[0];
    t.mat.uniforms.uTime.value = time;
    t.mat.uniforms.uOpacity.value = opacity;
    void e;
  }

  return {
    root,
    setIntensity(v) {
      intensity = Math.max(0, Math.min(1, v));
    },
    setOpacity(v) {
      opacity = Math.max(0, Math.min(1, v));
    },
    setSun(v) {
      sunDir.copy(v).normalize();
    },
    update(dt, follow) {
      time += dt;
      if (!follow) return;
      follow.updateWorldMatrix(true, false);
      const m = follow.matrixWorld;
      for (let e = 0; e < E; e++) {
        const t = trails[e];
        tmp.copy(ems[e]).applyMatrix4(m);
        t.cur.copy(tmp);
        if (!t.init || t.cur.distanceTo(t.last) > 600) {
          // first frame / teleport: restart the trail
          t.init = true;
          t.count = 0;
          t.head = -1;
          t.last.copy(t.cur);
          t.lastT = time;
        }
        let guard = 0;
        let d = t.cur.distanceTo(t.last);
        while (d >= spacing && guard++ < 48) {
          const k = spacing / d;
          t.last.lerp(t.cur, k);
          t.travel += spacing;
          const born = t.lastT + (time - t.lastT) * k;
          t.lastT = born;
          push(t, t.last.x, t.last.y, t.last.z, born, t.travel, intensity);
          d = t.cur.distanceTo(t.last);
        }
        rebuild(t, e);
        // glow quad
        const o = e * 12;
        for (let c = 0; c < 4; c++) {
          gPos[o + c * 3] = t.cur.x;
          gPos[o + c * 3 + 1] = t.cur.y;
          gPos[o + c * 3 + 2] = t.cur.z;
        }
      }
      gGeo.attributes.position.needsUpdate = true;
      gMat.uniforms.uTime.value = time;
      gMat.uniforms.uI.value = intensity * intensity * glow;
      gMat.uniforms.uSize.value = 0.5 + 0.9 * intensity;
      gMesh.visible = intensity > 0.01;
    },
    dispose() {
      for (const t of trails) {
        t.geo.dispose();
        t.mat.dispose();
      }
      material.dispose();
      gGeo.dispose();
      gMat.dispose();
    },
  };
}

function smooth(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

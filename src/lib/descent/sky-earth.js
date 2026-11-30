import * as THREE from "three";
import { ATMO_CHUNK, NOISE_CHUNK } from "./sky-glsl";

/**
 * Earth: NASA Blue Marble surface (+ night lights), derivative-aware procedural
 * detail layer, a separate cloud shell with soft shadows on the surface, and a
 * Rayleigh/Mie atmosphere shell.
 *
 * World model: planet radius EARTH_R (3000 units). The centre is placed by the
 * caller so the camera sits `alt` units above the surface.
 */

export const EARTH_R = 3000;
export const ATMO_H = 56; // atmosphere height (world units, stylised: ~9x scale height)
export const ATMO_HS = 9.5; // Rayleigh scale height
export const CLOUD_H = 6.5; // cloud shell height above the surface

const CLOUD_FN = /* glsl */ `
uniform float uCloudCov;
float cloudC(vec3 q){
  // swirl: domain-warp the coarse fields so systems curl, then add latitudinal banding
  vec3 wq = q + (nz3(q * 2.3 + vec3(1.1, 0.4, 2.2)).rgb - 0.5) * 0.34 + (nz3(q * 6.1 + 3.3).rgb - 0.5) * 0.09;
  float bands = 0.5 + 0.5 * sin(q.y * 9.0 + (nz3(q * 1.7).r - 0.5) * 6.0);
  float c = nz3(wq * 1.15 + vec3(0.31, 0.77, 0.12)).r * 0.46
          + nz3(wq * 3.9 + vec3(1.7, 0.2, 0.9)).r * 0.28
          + nz3(q * 14.0 + vec3(0.4, 3.1, 1.3)).g * 0.14
          + nz3(q * 52.0 + vec3(2.3, 0.6, 4.1)).r * 0.08
          + nz3(q * 210.0 + vec3(5.1, 1.2, 0.3)).r * 0.04;
  return 0.5 + (c - 0.5) * 3.2 + (bands - 0.5) * 0.22;
}
float cloudShape(float c){
  float thr = 0.72 - uCloudCov * 0.3;
  return smoothstep(thr, thr + 0.4, c);
}
float cloudD(vec3 q){ return cloudShape(cloudC(q) + adaptFbm(q) * 0.7); }
float cloudL(vec3 q){ return cloudShape(cloudC(q)); } // cheap: no screen-adaptive detail (shadows / relief taps)
`;

const VERT = /* glsl */ `
varying vec3 vWorld;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export function createEarth({ renderer, group, noiseTex }) {
  const disposables = [];
  const track = (o) => {
    disposables.push(o);
    return o;
  };

  const center = new THREE.Vector3();
  const U = {
    uNoise: { value: noiseTex },
    uCenter: { value: center },
    uSunDir: { value: new THREE.Vector3(0, 0, -1) },
    uSunTint: { value: new THREE.Color(1, 1, 1) },
    uR: { value: EARTH_R },
    uHa: { value: ATMO_H },
    uHs: { value: ATMO_HS },
    uSunI: { value: 20 },
    uK: { value: 1 },
    uAir: { value: 0 },
    uAirCol: { value: new THREE.Color(1.0, 0.42, 0.28) },
    uCloudCov: { value: 0.5 },
  };
  const rotM = { value: new THREE.Matrix3() };
  const cloudM = { value: new THREE.Matrix3() };

  /* ---- textures ---- */
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const loader = new THREE.TextureLoader();
  const dayTex = track(new THREE.Texture());
  const nightTex = track(new THREE.Texture());
  const texState = { value: 0 };
  let loaded = 0;
  const setup = (t, srgb) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = maxAniso;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
  };
  setup(dayTex, true);
  setup(nightTex, true);
  const load = (url, target) =>
    loader.load(
      url,
      (t) => {
        target.image = t.image;
        target.needsUpdate = true;
        t.dispose();
        try {
          renderer.initTexture(target);
        } catch {
          /* ignore */
        }
        loaded++;
        if (loaded >= 2) texState.value = 1;
      },
      undefined,
      () => {
        loaded++;
      }
    );
  load("/textures/earth-day-4k-v1.webp", dayTex);
  load("/textures/earth-night-4k-v1.webp", nightTex);

  /* ---- surface ---- */
  const surfMat = track(
    new THREE.ShaderMaterial({
      transparent: false,
      depthWrite: true,
      defines: { ATMO_STEPS: 10 },
      uniforms: {
        ...U,
        uDay: { value: dayTex },
        uNight: { value: nightTex },
        uRotM: rotM,
        uCloudM: cloudM,
        uVis: { value: 1 },
        uTexReady: texState,
        uHaze: { value: new THREE.Color() },
        uHazeK: { value: 0.0003 },
        uAmbient: { value: new THREE.Color() },
        uAtmoOn: { value: 1 },
        uShadow: { value: 1 },
        uTime: { value: 0 },
      },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        ${NOISE_CHUNK}
        ${ATMO_CHUNK}
        ${CLOUD_FN}
        uniform sampler2D uDay, uNight;
        uniform mat3 uRotM, uCloudM;
        uniform vec3 uHaze, uAmbient;
        uniform float uVis, uTexReady, uHazeK, uAtmoOn, uShadow, uTime;
        varying vec3 vWorld;

        void main(){
          vec3 rel = vWorld - uCenter;
          vec3 n = normalize(rel);
          vec3 rd = normalize(vWorld - cameraPosition);
          vec3 V = -rd;
          float dist = length(vWorld - cameraPosition);
          vec3 q = uRotM * n;
          gFw = length(fwidth(q));

          // equirect lookup with seam-safe derivatives (aniso + mips, no seam line)
          vec2 uv = vec2(atan(q.z, q.x) * 0.15915494 + 0.5, asin(clamp(q.y, -1.0, 1.0)) * 0.31830989 + 0.5);
          vec2 uvb = vec2(fract(uv.x + 0.5), uv.y);
          vec2 dx = dFdx(uv), dy = dFdy(uv);
          vec2 dxb = dFdx(uvb), dyb = dFdy(uvb);
          if (dot(dxb, dxb) + dot(dyb, dyb) < dot(dx, dx) + dot(dy, dy)) { dx = dxb; dy = dyb; }
          vec3 tex = textureGrad(uDay, uv, dx, dy).rgb;
          vec3 night = textureGrad(uNight, uv, dx, dy).rgb;
          tex = mix(vec3(0.012, 0.04, 0.12), tex, uTexReady);

          // --- classify water / land from the colour (blue dominance, low luminance)
          float lum = dot(tex, vec3(0.3, 0.55, 0.15));
          float blue = tex.b - max(tex.r, tex.g * 0.85);
          // detail noise, trilinear + mipmapped = analytically anti-aliased at any distance
          float d1 = nz3(q * 13.0).r;
          float d2 = nz3(q * 55.0 + 0.31).r;
          float af = adaptFbm(q);
          float det = clamp(0.5 + (d1 - 0.5) * 1.6 + (d2 - 0.5) * 1.2 + af * 2.4, 0.0, 1.0);
          d2 = clamp(0.5 + (d2 - 0.5) * 3.2, 0.0, 1.0);
          float water = smoothstep(0.004, 0.05, blue + (det - 0.5) * 0.045) * (1.0 - smoothstep(0.45, 0.7, lum));
          // land: break up flat colours with fractal detail, ocean: faint swell variation
          vec3 alb = tex;
          float ridge = 1.0 - abs(d2 * 2.0 - 1.0);
          alb *= mix(1.0 + (det - 0.5) * 1.8 + (ridge - 0.6) * 0.3, 1.0 + (d2 - 0.5) * 0.16, water);
          float gl = dot(alb, vec3(0.3, 0.55, 0.15));
          alb = mix(vec3(gl), alb, 1.0 + 0.35 * (1.0 - water));
          alb = mix(alb, alb * vec3(1.06, 1.0, 0.9), (d1 - 0.5) * (1.0 - water));
          // slightly richer oceans
          alb = mix(alb, alb * vec3(0.84, 0.95, 1.1), water * 0.5);
          // screen-space relief from the adaptive detail field (crisp terrain shading at any zoom)
          vec3 sunV = (viewMatrix * vec4(uSunDir, 0.0)).xyz;
          vec2 gh = vec2(dFdx(af), dFdy(af));
          float relief = 1.0 - clamp(dot(gh, normalize(sunV.xy + vec2(1e-4))) * 14.0, -0.45, 0.45) * (1.0 - water * 0.85);
          alb *= relief;

          // --- cloud shadow (sample the cloud field displaced along the sun ray)
          float ndl = dot(n, uSunDir);
          vec3 sunTan = uSunDir - n * ndl;
          float stl = length(sunTan);
          sunTan = stl > 1e-4 ? sunTan / stl : vec3(0.0);
          float off = (${(CLOUD_H / EARTH_R).toFixed(6)}) * sqrt(max(1.0 - ndl * ndl, 0.0)) / max(ndl, 0.15);
          vec3 qs = uCloudM * uRotM * normalize(n + (sunTan * off));
          float shadowC = cloudL(qs);
          float shade = 1.0 - shadowC * 0.55 * uShadow * smoothstep(0.0, 0.25, ndl);

          // --- lighting
          vec3 sunT = surfSun(ndl) * uSunTint;
          float day = smoothstep(-0.10, 0.16, ndl);
          vec3 lit = alb * sunT * max(ndl, 0.0) * 3.2 * shade;
          // wrap-around softness near the terminator
          lit += alb * sunT * smoothstep(-0.1, 0.12, ndl) * 0.05;
          vec3 col = lit + alb * uAmbient * 0.55 * (0.35 + 0.65 * day);

          // --- ocean sun glint
          vec3 wn = normalize(n + (vec3(nz3(q * 700.0).r, nz3(q * 700.0 + 0.4).r, nz3(q * 700.0 + 0.8).r) - 0.5) * 0.006 * smoothstep(900.0, 60.0, dist));
          vec3 H = normalize(uSunDir + V);
          float nh = max(dot(wn, H), 0.0);
          float spec = (pow(nh, 900.0) * 14.0 + pow(nh, 160.0) * 1.6 + pow(nh, 22.0) * 0.18) * water;
          float fres = pow(1.0 - max(dot(n, V), 0.0), 4.0);
          vec3 sk = vec3(0.22, 0.42, 0.85);
          col += sunT * spec * smoothstep(0.0, 0.2, ndl) * (1.0 - shadowC * 0.8);
          col += sk * fres * water * 0.4 * smoothstep(-0.2, 0.3, ndl);

          // --- night side: city lights
          float nightK = 1.0 - day;
          vec3 lights = night * vec3(1.0, 0.8, 0.55) * 2.6;
          col += lights * nightK * (1.0 - shadowC * 0.35);
          col += vec3(0.004, 0.008, 0.02) * (1.0 - day);

          // --- atmosphere: aerial perspective + reddened terminator
          vec3 trans;
          vec3 ins = atmoScatter(cameraPosition - uCenter, rd, dist, trans);
          col = mix(col, col * mix(vec3(1.0), trans, 0.6) + ins * 0.65, uAtmoOn);
          // legacy near-ground haze towards the horizon colour (blends into the sky dome)
          float fog = 1.0 - exp(-dist * uHazeK);
          col = mix(col, uHaze * (1.0 + 0.4 * fog), fog);

          gl_FragColor = vec4(col, uVis);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  );
  const earthGeo = track(new THREE.SphereGeometry(EARTH_R, 256, 128));
  const earth = new THREE.Mesh(earthGeo, surfMat);
  earth.frustumCulled = false;
  earth.renderOrder = -500;
  group.add(earth);

  /* ---- cloud shell ---- */
  const shellMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
      defines: { ATMO_STEPS: 6 },
      uniforms: {
        ...U,
        uRotM: rotM,
        uCloudM: cloudM,
        uAmt: { value: 1 },
        uHaze: { value: new THREE.Color() },
        uHazeK: { value: 0.0003 },
        uAtmoOn: { value: 1 },
        uAmbient: { value: new THREE.Color() },
      },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        ${NOISE_CHUNK}
        ${ATMO_CHUNK}
        ${CLOUD_FN}
        uniform mat3 uRotM, uCloudM;
        uniform vec3 uHaze, uAmbient;
        uniform float uAmt, uHazeK, uAtmoOn;
        varying vec3 vWorld;
        void main(){
          vec3 rel = vWorld - uCenter;
          vec3 n = normalize(rel);
          vec3 rd = normalize(vWorld - cameraPosition);
          float dist = length(vWorld - cameraPosition);
          vec3 q = uCloudM * uRotM * n;
          gFw = length(fwidth(q));
          float d = cloudD(q);
          float ndl = dot(n, uSunDir);
          // relief: compare with the field nudged toward the sun
          vec3 sunTan = uSunDir - n * ndl;
          float stl = length(sunTan);
          sunTan = stl > 1e-4 ? sunTan / stl : vec3(0.0);
          float dS = cloudL(uCloudM * uRotM * normalize(n + sunTan * 0.0022));
          float lighting = clamp(0.78 + (d - dS) * 1.7, 0.4, 1.25);
          float tops = smoothstep(0.0, 0.9, d);
          vec3 sunT = surfSun(ndl) * uSunTint;
          float day = smoothstep(-0.12, 0.2, ndl);
          vec3 col = sunT * (0.06 + max(ndl, 0.0) * 1.9) * lighting * mix(0.86, 1.0, tops);
          col += uAmbient * 0.3 * day + vec3(0.006, 0.010, 0.02) * (1.0 - day);
          vec3 trans;
          vec3 ins = atmoScatter(cameraPosition - uCenter, rd, dist, trans);
          col = mix(col, col * trans + ins, uAtmoOn);
          float fog = 1.0 - exp(-dist * uHazeK);
          col = mix(col, uHaze, fog * 0.8);
          float a = d * uAmt;
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  );
  const shellGeo = track(new THREE.SphereGeometry(EARTH_R + CLOUD_H, 256, 128));
  const shell = new THREE.Mesh(shellGeo, shellMat);
  shell.frustumCulled = false;
  shell.renderOrder = -480;
  group.add(shell);

  /* ---- atmosphere (rays that miss the planet) ---- */
  const atmoMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      defines: { ATMO_STEPS: 14 },
      uniforms: { ...U, uStrength: { value: 1 } },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        ${ATMO_CHUNK}
        uniform float uStrength;
        varying vec3 vWorld;
        void main(){
          vec3 ro = cameraPosition - uCenter;
          vec3 rd = normalize(vWorld - cameraPosition);
          // planet hit (slightly shrunk so the polygonal Earth mesh edge never leaves a gap): the Earth already scattered those pixels
          vec2 hp = raySph(ro, rd, uR * 0.9998);
          if (hp.y > 0.0 && hp.x > 0.0) discard;
          vec2 hp2 = raySph(ro, rd, uR);
          float tMax = (hp2.y > 0.0 && hp2.x > 0.0) ? hp2.x : 1e5;
          vec3 trans;
          vec3 ins = atmoScatter(ro, rd, tMax, trans);
          gl_FragColor = vec4(ins * uStrength, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
  );
  const atmoGeo = track(new THREE.SphereGeometry((EARTH_R + ATMO_H) * 1.012, 128, 64));
  const atmo = new THREE.Mesh(atmoGeo, atmoMat);
  atmo.frustumCulled = false;
  atmo.renderOrder = -490;
  group.add(atmo);

  const _m4 = new THREE.Matrix4();
  const _m4b = new THREE.Matrix4();

  return {
    earth,
    center,
    /**
     * @param o { center, sunDir, sunCol, haze, ambient, hazeK, vis, atmo, shell, cloudCov, spin, tilt, t, alt, sunI }
     */
    update(o) {
      center.copy(o.center);
      earth.position.copy(center);
      shell.position.copy(center);
      atmo.position.copy(center);
      const showEarth = o.vis > 0.004;
      earth.visible = showEarth;
      shell.visible = showEarth && o.shell > 0.004;
      atmo.visible = showEarth && o.atmo > 0.004;

      const S = o.scale;
      for (const m of [earth, shell, atmo]) m.scale.setScalar(S);
      U.uR.value = EARTH_R * S;
      U.uHa.value = ATMO_H * S;
      U.uHs.value = ATMO_HS * S;
      U.uK.value = 1 / S;
      U.uAir.value = o.air;
      U.uSunDir.value.copy(o.sunDir);
      U.uSunTint.value.setRGB(1, 0.985, 0.95).multiply(o.sunCol).multiplyScalar(0.55).lerp(_white, 0.8);
      U.uSunI.value = o.sunI;
      U.uCloudCov.value = o.cloudCov;

      _m4.makeRotationX(o.tilt);
      _m4b.makeRotationY(o.spin);
      _m4.multiply(_m4b);
      rotM.value.setFromMatrix4(_m4);
      cloudM.value.setFromMatrix4(_m4b.makeRotationY(o.t * 0.0005));

      const su = surfMat.uniforms;
      su.uVis.value = Math.min(1, o.vis);
      surfMat.transparent = o.vis < 0.999;
      su.uHaze.value.copy(o.haze);
      su.uHazeK.value = o.hazeK;
      su.uAmbient.value.copy(o.ambient);
      su.uAtmoOn.value = o.atmo > 0.004 ? Math.min(1, o.atmo) : 0;
      su.uShadow.value = o.shell;
      su.uTime.value = o.t;

      const hu = shellMat.uniforms;
      hu.uAmt.value = o.shell * Math.min(1, o.vis);
      hu.uHaze.value.copy(o.haze);
      hu.uHazeK.value = o.hazeK;
      hu.uAtmoOn.value = su.uAtmoOn.value;
      hu.uAmbient.value.copy(o.ambient);
      const inside = o.alt < CLOUD_H * S;
      const side = inside ? THREE.BackSide : THREE.FrontSide;
      if (shellMat.side !== side) {
        shellMat.side = side;
        shellMat.needsUpdate = true;
      }

      atmoMat.uniforms.uStrength.value = o.atmo * Math.min(1, o.vis * 2);
    },
    dispose() {
      group.remove(earth, shell, atmo);
      disposables.forEach((d) => d.dispose && d.dispose());
    },
  };
}

const _white = new THREE.Color(1, 1, 1);

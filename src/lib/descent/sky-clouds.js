import * as THREE from "three";
import { NOISE_CHUNK } from "./sky-glsl";

/**
 * Volumetric cloud deck, in the spirit of Vanta's "clouds2": a raymarched fbm
 * density read from a noise texture (here a generated tileable 3D volume),
 * lit with a single cheap sun-direction tap. Marching is bounded to a flat
 * slab (analytic entry/exit) with <= STEPS samples, so empty sky costs nothing.
 *
 * Output is premultiplied alpha. gl_FragDepth is set to the slab entry point so
 * vehicles in front of the deck stay crisp while the deck covers anything
 * behind/inside it.
 */

export const CLOUD_STEPS = 26;

export function createCloudDeck({ group, noiseTex }) {
  const disposables = [];
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    defines: { STEPS: CLOUD_STEPS },
    uniforms: {
      uNoise: { value: noiseTex },
      uTop: { value: -330 },
      uThick: { value: 70 },
      uTime: { value: 0 },
      uVis: { value: 0 },
      uCover: { value: 0.6 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunCol: { value: new THREE.Color() },
      uColTop: { value: new THREE.Color() },
      uColBot: { value: new THREE.Color() },
      uAmb: { value: new THREE.Color() },
      uHaze: { value: new THREE.Color() },
      uWhiteLo: { value: new THREE.Color() },
      uWhiteHi: { value: new THREE.Color() },
      uWhite: { value: 0 },
      uMaxLen: { value: 900 },
      uScale: { value: 1 / 340 },
      uAnchor: { value: new THREE.Vector2() },
      uTint: { value: new THREE.Color(1, 1, 1) },
      uCamUp: { value: new THREE.Vector3(0, 1, 0) },
      uLimb: { value: -1 },
      uLimbFade: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE_CHUNK}
      uniform float uTop, uThick, uTime, uVis, uCover, uWhite, uMaxLen, uScale;
      uniform vec3 uTint;
      uniform float uLimb, uLimbFade;
      uniform vec3 uCamUp;
      uniform vec3 uSunDir, uSunCol, uColTop, uColBot, uAmb, uHaze, uWhiteLo, uWhiteHi;
      uniform vec2 uAnchor;
      uniform mat4 projectionMatrix;
      varying vec3 vWorld;

      float gT = 0.0;
      float gDt = 0.0;
      float slabDensity(vec3 p, float h, float detail){
        vec3 w = vec3(p.x - uAnchor.x, p.y, p.z - uAnchor.y) * uScale;
        w.xz += vec2(uTime * 0.0031, uTime * 0.0014);
        // domain warp + two incommensurate base fields: no visible tiling
        w.xz += (nz3(w * 0.37 + 0.2).rb - 0.5) * 0.9;
        float cov = nz3(w * 0.21 + vec3(0.1, 0.0, 0.7)).r;
        vec4 a = nz3(w * 0.78);
        vec4 a2 = nz3(vec3(w.z, w.y, -w.x) * 0.53 + 0.41);
        float base = a.g * 0.3 + a.r * 0.2 + a2.g * 0.3 + a2.r * 0.2;
        float prof = smoothstep(0.0, 0.2, h) * smoothstep(1.02, 0.5, h);
        float f = base + (cov - 0.5) * 0.55 + (uCover - 0.5) * 0.9 - (1.0 - prof) * 0.55;
        if (detail > 0.5) {
          vec4 b = nz3(w * 2.9 + 0.17);
          vec4 c = nz3(w * 5.7 + 0.53);
          f -= (1.0 - b.b) * 0.13 * (1.0 - h * 0.35) + (1.0 - c.a) * 0.1 * (1.0 - h * 0.35) * (1.0 - smoothstep(120.0, 520.0, gT));
        }
        return clamp((f - 0.56) * mix(4.4, 1.5, smoothstep(8.0, 45.0, gDt)), 0.0, 1.0);
      }

      void main(){
        vec3 ro = cameraPosition;
        vec3 rd = normalize(vWorld - cameraPosition);
        float yBot = uTop - uThick;
        float tA = (uTop - ro.y) / (abs(rd.y) < 1e-4 ? 1e-4 : rd.y);
        float tB = (yBot - ro.y) / (abs(rd.y) < 1e-4 ? 1e-4 : rd.y);
        float tEnter = min(tA, tB);
        float tExit = max(tA, tB);
        bool inside = ro.y < uTop && ro.y > yBot;
        if (inside) { tEnter = 0.0; tExit = rd.y > 1e-4 ? tA : (rd.y < -1e-4 ? tB : uMaxLen); }
        tEnter = max(tEnter, 0.0);
        tExit = min(tExit, tEnter + uMaxLen);
        if (tExit <= tEnter || uVis < 0.002) discard;

        float len = tExit - tEnter;
        float jit = ign(gl_FragCoord.xy);
        float sunDot = dot(rd, uSunDir);
        float phase = 0.55 + 1.9 * pow(max(sunDot, 0.0), 6.0) + 0.9 * pow(max(sunDot, 0.0), 40.0);

        float T = 1.0;
        vec3 acc = vec3(0.0);
        float tFirst = -1.0;
        float lStep = uThick * 0.22;
        for (int i = 0; i < STEPS; i++){
          // steps are denser near the camera (u^1.5) where the clouds are seen in detail
          float u0 = (float(i) + jit) / float(STEPS);
          float u1 = (float(i) + 1.0 + jit) / float(STEPS);
          float t = tEnter + len * pow(u0, 1.5);
          float dt = len * (pow(u1, 1.5) - pow(u0, 1.5));
          vec3 p = ro + rd * t;
          gT = t;
          gDt = dt;
          float h = clamp((p.y - yBot) / uThick, 0.0, 1.0);
          float d = slabDensity(p, h, 1.0);
          if (d > 0.01) {
            if (tFirst < 0.0) tFirst = t;
            // single tap toward the sun (no detail) + height gradient
            float dl = slabDensity(p + uSunDir * lStep * 1.5, clamp(h + uSunDir.y * lStep * 1.5 / uThick, 0.0, 1.0), 0.0);
            float Tl = exp(-dl * 7.4);
            float powder = 1.0 - exp(-d * 4.5);
            vec3 amb = mix(uColBot, uColTop * 0.78, smoothstep(0.0, 1.0, h)) * (0.36 + 0.3 * uAmb.b);
            vec3 sunL = uSunCol * Tl * phase * mix(0.55, 1.0, powder);
            vec3 c = amb + sunL * mix(0.45, 1.1, h);
            float a = 1.0 - exp(-d * dt * 0.085);
            acc += c * a * T;
            T *= 1.0 - a;
            if (T < 0.03) break;
          }
        }
        // before the world-lock the deck follows the curved planet: hide it above the Earth's limb
        float limbVis = mix(1.0, smoothstep(uLimb, uLimb - 0.07, rd.y), uLimbFade);
        float alpha = (1.0 - T) * uVis * limbVis;
        if (alpha < 0.002) discard;
        vec3 col = acc / max(1.0 - T, 1e-3);
        col *= uTint;
        // distance haze toward the horizon colour (aerial perspective)
        float tH = tFirst < 0.0 ? tEnter : tFirst;
        float hz = 1.0 - exp(-tH * 0.0022);
        col = mix(col, uHaze, hz * 0.88);
        // whiteout: interior converges on the exact hand-off colours
        vec3 wh = mix(uWhiteLo, uWhiteHi, smoothstep(-0.32, 0.34, dot(rd, uCamUp)));
        col = mix(col, wh, uWhite);
        gl_FragColor = vec4(col * alpha, alpha);

        // depth of the entry point so vehicles in front stay in front
        vec4 clip = projectionMatrix * viewMatrix * vec4(ro + rd * tEnter, 1.0);
        gl_FragDepth = clamp(clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  disposables.push(mat);
  const geo = new THREE.SphereGeometry(3100, 32, 16);
  disposables.push(geo);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -300;
  group.add(mesh);

  return {
    mesh,
    mat,
    dispose() {
      group.remove(mesh);
      disposables.forEach((d) => d.dispose && d.dispose());
    },
  };
}

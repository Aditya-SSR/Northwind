import * as THREE from "three";
import { NOISE_CHUNK } from "./sky-glsl";

/**
 * Re-entry "plasma veil": a soft additive glow wrapped around the camera.
 * It lives at the periphery of the frame (centre stays clear), flows outward
 * like air rushing past, and is built from low-frequency angular noise, so it
 * reads as soft wisps of heat - never as thin lines.
 */
export function createGlowVeil({ group, noiseTex }) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true, // vehicles (nearer than the veil sphere) stay clean; the Earth surface is farther
    blending: THREE.AdditiveBlending,
    fog: false,
    uniforms: {
      uNoise: { value: noiseTex },
      uTime: { value: 0 },
      uStr: { value: 0 },
      uFwd: { value: new THREE.Vector3(0, 0, -1) },
      uRight: { value: new THREE.Vector3(1, 0, 0) },
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uSpeed: { value: 1 },
      uBlue: { value: 0 },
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
      uniform float uTime, uStr, uSpeed, uBlue;
      uniform vec3 uFwd, uRight, uUp;
      varying vec3 vWorld;
      void main(){
        vec3 rd = normalize(vWorld - cameraPosition);
        float c = clamp(dot(rd, uFwd), -1.0, 1.0);
        float a = acos(c);                       // angle from the view axis
        float th = atan(dot(rd, uUp), dot(rd, uRight));
        vec2 dir = vec2(cos(th), sin(th));
        // soft radial flow: angular noise (low frequency) advected outward along the axis
        float t = uTime * 0.55 * uSpeed;
        float n1 = nz3(vec3(dir * 1.6, a * 1.4 - t)).r;
        float n2 = nz3(vec3(dir * 3.1 + 7.0, a * 2.6 - t * 1.7)).r;
        float w = clamp(0.5 + ((n1 - 0.5) * 0.65 + (n2 - 0.5) * 0.35) * 3.4, 0.0, 1.0);
        float edge = smoothstep(0.16, 0.7, a);
        float rim = pow(edge, 1.4);
        float body = rim * (0.18 + 1.5 * w * w);
        // hot core near the edge of the veil, orange then magenta-pink at the frame corners
        vec3 hot = vec3(1.0, 0.8, 0.45);
        vec3 org = vec3(1.0, 0.34, 0.06);
        vec3 pnk = vec3(1.0, 0.12, 0.3);
        vec3 col = mix(hot, org, smoothstep(0.2, 0.5, a));
        col = mix(col, pnk, smoothstep(0.45, 0.8, a) * 0.7);
        // as the air thickens the plasma cools: orange/pink -> luminous blue-white
        vec3 cool = mix(vec3(0.75, 0.9, 1.0), vec3(0.35, 0.6, 1.0), smoothstep(0.3, 0.75, a));
        col = mix(col, cool, uBlue);
        float soft = smoothstep(0.1, 0.3, a); // keep the centre of the frame clear
        gl_FragColor = vec4(col * body * soft * uStr, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const geo = new THREE.SphereGeometry(130, 32, 16);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 800;
  mesh.visible = false;
  group.add(mesh);
  return {
    mesh,
    mat,
    dispose() {
      group.remove(mesh);
      geo.dispose();
      mat.dispose();
    },
  };
}

/**
 * Shared GLSL chunks for the sky system.
 *
 * ATMO_CHUNK: analytic-ish single scattering (Rayleigh + a little Mie) for a
 * spherical planet. Everything is in WORLD units; `uR` is the planet radius,
 * `uHa` the atmosphere height, `uHs` the Rayleigh scale height.
 */

export const NOISE_CHUNK = /* glsl */ `
uniform sampler3D uNoise;
vec4 nz3(vec3 p){ return texture(uNoise, p); }
// Screen-adaptive detail: octaves are chosen from the pixel footprint (gFw = |fwidth(q)|) so the finest
// visible noise is always ~1 texel per pixel, crossfaded per octave = crisp at any zoom, no pixel blocks.
float gFw = 1e-4;
float adaptFbm(vec3 q){
  float L = clamp(log2(1.0 / (max(gFw, 1e-9) * 40.0)), 4.0, 24.0);
  float lb = floor(L);
  float acc = 0.0;
  for (int j = 0; j < 5; j++) {
    float lev = lb + 1.0 - float(j);
    float x = L - lev; // -1 .. 4
    float a = smoothstep(-1.0, 0.0, x) * pow(0.74, max(x, 0.0)) * (1.0 - smoothstep(3.0, 4.0, x));
    float n = nz3(q * exp2(lev) + fract(lev * 0.6180339) * 7.0).r;
    acc += (n - 0.5) * a;
  }
  return acc; // ~ -0.3 .. 0.3
}
float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

export const ATMO_CHUNK = /* glsl */ `
uniform vec3 uCenter, uSunDir, uSunTint;
uniform float uR, uHa, uHs, uSunI, uK, uAir;
uniform vec3 uAirCol;

const vec3 BETA_R = vec3(0.0052, 0.0122, 0.0300);
const float BETA_M = 0.0016;

// returns t0,t1 of ray/sphere (relative to the sphere centre); t1 < 0 = miss
vec2 raySph(vec3 ro, vec3 rd, float r){
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0, -2.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

// sun optical-depth multiplier for a point at radius r with sun cosine mu
float sunPath(float mu, float r){
  float sh = sqrt(max(1.0 - (uR * uR) / (r * r), 0.0));
  float shadow = smoothstep(-sh - 0.07, -sh + 0.03, mu);
  float m = clamp(mu * 0.92 + 0.14, 0.05, 1.2);
  return min(1.0 / m, 20.0) * shadow + (1.0 - shadow) * 40.0;
}

// in-scatter along ro->rd (ro relative to the centre) up to tMax. trans = view transmittance.
vec3 atmoScatter(vec3 ro, vec3 rd, float tMax, out vec3 trans){
  trans = vec3(1.0);
  vec2 hit = raySph(ro, rd, uR + uHa);
  float t0 = max(hit.x, 0.0);
  float t1 = min(hit.y, tMax);
  if (hit.y < 0.0 || t1 <= t0) return vec3(0.0);
  float ds = (t1 - t0) / float(ATMO_STEPS);
  float mu0 = dot(rd, uSunDir);
  float phR = 0.0596831 * (1.0 + mu0 * mu0);
  float g = 0.78;
  float phM = 0.0795775 * (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu0, 1.5);
  vec3 tau = vec3(0.0);
  vec3 sum = vec3(0.0);
  vec3 air = vec3(0.0);
  float jit = 0.5;
  for (int i = 0; i < ATMO_STEPS; i++){
    vec3 p = ro + rd * (t0 + (float(i) + jit) * ds);
    float r = length(p);
    float h = max(r - uR, 0.0);
    float rho = exp(-h / uHs);
    float rhoM = exp(-h / (uHs * 0.2));
    float mu = dot(p / r, uSunDir);
    float sp = sunPath(mu, r);
    vec3 ext = (BETA_R * rho + BETA_M * rhoM) * uK;
    tau += ext * ds;
    vec3 tSun = exp(-(BETA_R * rho + BETA_M * rhoM * 1.1) * uK * uHs * sp * 0.6);
    sum += tSun * exp(-tau) * (BETA_R * rho * phR * uK + BETA_M * rhoM * phM * uK * 0.6) * ds;
    // airglow: a thin emissive layer high in the atmosphere (visible as a luminous band on the limb and as a haze looking down)
    float ag = exp(-pow((h - uHa * 0.55) / (uHa * 0.1), 2.0));
    air += uAirCol * ag * (ds / (uHa * 0.1)) * 0.05 * exp(-tau.b * 0.5);
  }
  trans = exp(-tau);
  return sum * uSunTint * uSunI + air * uAir;
}

// sun colour reaching a surface point with normal-sun cosine mu (reddens near the terminator)
vec3 surfSun(float mu){
  vec3 tau = BETA_R * uK * uHs * 0.5 * min(1.0 / clamp(mu * 0.92 + 0.14, 0.05, 1.2), 14.0);
  return exp(-tau);
}
`;

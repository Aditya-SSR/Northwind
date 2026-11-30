import * as THREE from "three";
import { assetUrl } from "./assets";

/**
 * Huge cinematic GLASS title card (Monument Extended), meant to sit behind a
 * vehicle so the vehicle partly occludes the letters.
 *
 *   const card = createTitleCard("NX-X1", { width: 22, opacity: 1, accent: 0xff5a00 });
 *   scene.add(card.root);           // faces +Z; the director orients it
 *   card.update(dt, elapsed);       // gentle parallax drift + sheen sweep
 *   card.setOpacity(0..1);          // fades everything
 *   card.dispose();
 *
 * Technique: the text is rasterised once to a canvas (font loaded internally,
 * the card appears a frame or two late), converted into a signed distance
 * field (one 8-bit channel, TinySDF-style sub-pixel EDT) and drawn on ONE
 * plane by a custom shader that fakes frosted glass analytically: translucent
 * gradient fill, frost grain, bevel lighting from the SDF gradient, thin bright
 * edge line, soft inner glow, outer bloom halo, a drifting specular sheen and
 * a faint accent kiss on the shadow-side edge.
 *
 * Why not MeshPhysicalMaterial transmission: three's transmission pass only
 * captures OPAQUE objects into its own render target (clouds/stars/sprites are
 * invisible to it), re-renders the whole opaque scene a second time every
 * frame, and its internal target is separate from the director's MSAA/HDR
 * target - too costly and not robust. The analytic shader is one draw call.
 */

const FONT_URL = "/fonts/MonumentExtended-Regular-v1.woff2";
const FONT_FAMILY = "NWMonument";
const SDF_RANGE = 48; // px of distance encoded each side of the edge
const SDF_W = 1400; // raster width of the SDF texture

let fontPromise = null;
function loadFont() {
  if (fontPromise) return fontPromise;
  fontPromise = (async () => {
    try {
      if (typeof document === "undefined" || typeof FontFace === "undefined") return false;
      const ff = new FontFace(FONT_FAMILY, `url(${assetUrl(FONT_URL)})`);
      await ff.load();
      document.fonts.add(ff);
      return true;
    } catch {
      return false;
    }
  })();
  return fontPromise;
}

/* ---- Felzenszwalb 1D squared distance transform (as in Mapbox TinySDF) ---- */
function edt1d(grid, offset, stride, length, f, v, z) {
  v[0] = 0;
  z[0] = -1e20;
  z[1] = 1e20;
  f[0] = grid[offset];
  for (let q = 1, k = 0, s = 0; q < length; q++) {
    f[q] = grid[offset + q * stride];
    const q2 = q * q;
    do {
      const r = v[k];
      s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2;
    } while (s <= z[k] && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = 1e20;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k];
    const qr = q - r;
    grid[offset + q * stride] = f[r] + qr * qr;
  }
}
function edt(grid, w, h, f, v, z) {
  for (let x = 0; x < w; x++) edt1d(grid, x, w, h, f, v, z);
  for (let y = 0; y < h; y++) edt1d(grid, y * w, 1, w, f, v, z);
}

function buildSdf(text, fontReady) {
  const family = fontReady ? `"${FONT_FAMILY}", sans-serif` : "system-ui, sans-serif";
  const weight = fontReady ? "400" : "800";
  const pad = SDF_RANGE + 20;
  const meas = document.createElement("canvas").getContext("2d");
  const probe = 200;
  meas.font = `${weight} ${probe}px ${family}`;
  meas.letterSpacing = "0px";
  const m = meas.measureText(text);
  const asc = m.actualBoundingBoxAscent || probe * 0.72;
  const desc = m.actualBoundingBoxDescent || 0;
  const left = m.actualBoundingBoxLeft || 0;
  const right = m.actualBoundingBoxRight || m.width;
  const inkW = left + right;
  const inkH = asc + desc;
  const scale = (SDF_W - pad * 2) / inkW;
  const W = SDF_W;
  const H = Math.ceil(inkH * scale + pad * 2);

  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#fff";
  ctx.font = `${weight} ${probe * scale}px ${family}`;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillText(text, pad + left * scale, pad + asc * scale);
  const img = ctx.getImageData(0, 0, W, H).data;

  const n = W * H;
  const outer = new Float64Array(n);
  const inner = new Float64Array(n);
  const INF = 1e20;
  for (let i = 0; i < n; i++) {
    const a = img[i * 4] / 255;
    if (a >= 1) {
      outer[i] = 0;
      inner[i] = INF;
    } else if (a <= 0) {
      outer[i] = INF;
      inner[i] = 0;
    } else {
      const d = 0.5 - a;
      outer[i] = d > 0 ? d * d : 0;
      inner[i] = d < 0 ? d * d : 0;
    }
  }
  const len = Math.max(W, H);
  const f = new Float64Array(len);
  const v = new Uint16Array(len);
  const z = new Float64Array(len + 1);
  edt(outer, W, H, f, v, z);
  edt(inner, W, H, f, v, z);

  // DataTexture row 0 = v 0 = bottom of the plane, canvas row 0 = top -> flip rows
  const out = new Uint8Array(n);
  for (let y = 0; y < H; y++) {
    const src = (H - 1 - y) * W;
    const dst = y * W;
    for (let x = 0; x < W; x++) {
      const d = Math.sqrt(outer[src + x]) - Math.sqrt(inner[src + x]); // + outside, - inside
      const t = 0.5 - d / (2 * SDF_RANGE); // >0.5 inside
      out[dst + x] = Math.max(0, Math.min(255, Math.round(t * 255)));
    }
  }
  return { data: out, w: W, h: H };
}

/* -------------------------------------------------------------------------- */

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main(){
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FRAG = /* glsl */ `
  precision highp float;
  uniform sampler2D uSdf;
  uniform vec2 uTexel;      // 1/texture size
  uniform vec2 uAspect;     // (W/H, 1)
  uniform float uRange;     // sdf range in px
  uniform float uTime;
  uniform float uOpacity;
  uniform vec3 uAccent;
  uniform float uPxPerH;    // sdf px per plane-height (for sheen scale)
  varying vec2 vUv;

  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
  }
  // signed distance in px, +inside
  float sd(vec2 uv){ return (texture2D(uSdf, uv).r - 0.5) * 2.0 * uRange; }

  void main(){
    float d = sd(vUv);                       // px, +inside
    float aa = max(fwidth(d), 0.35);

    // texture-space gradient (points inward)
    vec2 e = uTexel * 1.5;
    vec2 g = vec2(sd(vUv + vec2(e.x, 0.0)) - sd(vUv - vec2(e.x, 0.0)),
                  sd(vUv + vec2(0.0, e.y)) - sd(vUv - vec2(0.0, e.y)));
    vec2 inward = g / max(length(g), 1e-4);
    vec2 outward = -inward;

    float inside = smoothstep(-aa, aa, d);
    float vy = vUv.y;

    // light from upper-left: +1 on lit edges, -1 on shadow-side edges
    vec2 L = normalize(vec2(-0.55, 0.85));
    float facing = dot(outward, L);
    float litEdge = smoothstep(-0.15, 0.9, facing);
    float shadEdge = smoothstep(0.05, 0.95, -facing);

    vec3 ice = vec3(0.84, 0.93, 1.0);
    vec3 deep = vec3(0.02, 0.09, 0.30);
    vec3 acc = uAccent;

    // ---- soft drop shadow beneath the glass (gives depth over bright clouds) ----
    float dsh = (texture2D(uSdf, vUv + vec2(0.006, -0.018), 2.5).r - 0.5) * 2.0 * uRange;
    float shadowA = smoothstep(-14.0, 26.0, dsh) * (1.0 - inside) * 0.42;

    // ---- frosted body: luminous top, clear-ish bottom ----
    float depthIn = clamp(d / 30.0, 0.0, 1.0);
    float topGrad = smoothstep(0.0, 1.0, vy);
    float bodyA = mix(0.14, 0.46, topGrad * topGrad + 0.25 * topGrad);
    bodyA *= mix(1.15, 0.78, depthIn);       // thicker glass reads at the rim
    float grain = vnoise(vUv * vec2(700.0, 700.0 / uAspect.x) + uTime * 0.1);
    float cloud = vnoise(vUv * vec2(6.0, 6.0 / uAspect.x) + vec2(uTime * 0.03, -uTime * 0.02));
    bodyA += ((grain - 0.5) * 0.025 + (cloud - 0.5) * 0.07) * inside;
    // cold gradient: pure ice at the top, slightly deeper blue lower down
    vec3 bodyC = mix(vec3(0.62, 0.80, 1.0), ice, topGrad);
    // deep blue "tint" density in the lower body keeps letters legible on white backdrops
    float tintA = (0.34 - 0.22 * topGrad) * mix(0.5, 1.0, depthIn) * inside;

    // ---- diagonal sheen bands ----
    float ph = (vUv.x * uAspect.x * 0.55 + vUv.y * 0.9) - uTime * 0.06;
    float band = smoothstep(0.0, 0.5, sin(ph * 5.2) * 0.5 + 0.5);
    float sheen = pow(band, 6.0) * 0.22 + pow(smoothstep(0.35, 1.0, sin(ph * 2.1 + 1.0) * 0.5 + 0.5), 5.0) * 0.09;
    sheen *= inside * (0.35 + 0.65 * topGrad);

    // ---- bevel: chamfer band hugging the inside edge ----
    float bev = (1.0 - smoothstep(0.0, 15.0, d)) * inside;     // 1 at the edge -> 0 deep inside
    bev *= bev;
    float bevLit = bev * litEdge;
    float bevShad = bev * shadEdge;
    float inner = exp(-max(d, 0.0) / 9.0) * inside;

    // ---- crisp lines ----
    float lw = 1.1;
    float line = 1.0 - smoothstep(lw * 0.5, lw * 0.5 + aa * 1.2, abs(d - lw * 0.5));
    float line2 = (1.0 - smoothstep(0.0, 1.2 + aa, abs(d - 14.0))) * inside;   // refraction contour of the slab bottom
    float key = (1.0 - smoothstep(0.0, 1.5 + aa, abs(d + 1.5))) * (1.0 - inside);
    float halo = exp(-max(-d, 0.0) / 12.0) * (1.0 - inside);

    // ---- compose (premultiplied) ----
    vec3 rgb = vec3(0.0);
    float a = 0.0;

    // drop shadow
    rgb += deep * shadowA;
    a += shadowA;
    // dark outer keyline for definition on bright backdrops
    rgb += deep * key * 0.5;
    a += key * 0.5;
    // blue tint density
    rgb += deep * 1.4 * tintA;
    a += tintA;
    // frosted body
    rgb += bodyC * bodyA * inside;
    a += bodyA * inside;
    // sheen as light
    rgb += vec3(1.0) * sheen;
    // bevel lighting: bright white chamfer on lit edges, warm accent glass on the shadow side
    rgb += vec3(1.0) * bevLit * 0.55;
    a += bevLit * 0.20;
    rgb += mix(ice, acc * 1.2, 0.75) * bevShad * 0.40;
    a += bevShad * 0.10;
    rgb += mix(ice, acc, shadEdge * 0.7) * inner * (0.08 + 0.10 * litEdge);
    // crisp hairline (HDR so bloom lifts it)
    vec3 lineCol = mix(vec3(1.0) * 1.8, mix(vec3(1.0), acc * 2.4, 0.9) * 1.35, shadEdge * 0.9);
    float lineI = line * (0.35 + 0.65 * litEdge + 0.35 * shadEdge);
    rgb += lineCol * lineI;
    a += lineI * 0.55;
    rgb += mix(ice, acc, shadEdge * 0.35) * line2 * (0.05 + 0.12 * litEdge);
    // outer halo (very faint cold glow)
    rgb += mix(ice, acc, shadEdge * 0.5) * halo * (0.03 + 0.05 * litEdge);

    gl_FragColor = vec4(rgb, clamp(a, 0.0, 1.0)) * uOpacity;
    #include <colorspace_fragment>
  }
`;

export function createTitleCard(text, opts = {}) {
  const width = opts.width ?? 22;
  let opacity = opts.opacity ?? 1;
  const accent = new THREE.Color(opts.accent ?? 0xff5a00);

  const root = new THREE.Group();
  root.name = `titlecard:${text}`;
  const drift = new THREE.Group();
  root.add(drift);

  const geo = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uSdf: { value: null },
      uTexel: { value: new THREE.Vector2(1 / SDF_W, 1 / 400) },
      uAspect: { value: new THREE.Vector2(3, 1) },
      uRange: { value: SDF_RANGE },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
      uAccent: { value: new THREE.Vector3(accent.r, accent.g, accent.b) },
      uPxPerH: { value: 400 },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, // premultiplied
    blendDst: THREE.OneMinusSrcAlphaFactor,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10; // behind everything transparent; the vehicle's depth occludes it
  mesh.frustumCulled = false;
  mesh.visible = false;
  drift.add(mesh);

  let tex = null;
  let disposed = false;
  let t = 0;

  const ready = (async () => {
    try {
      const ok = await loadFont();
      if (disposed) return;
      // let the browser breathe a frame before the (~50ms) distance transform
      await new Promise((r) => requestAnimationFrame(() => r()));
      if (disposed) return;
      const { data, w, h } = buildSdf(String(text), ok);
      tex = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.UnsignedByteType);
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = 8;
      tex.flipY = false;
      tex.needsUpdate = true;
      const u = mat.uniforms;
      u.uSdf.value = tex;
      u.uTexel.value.set(1 / w, 1 / h);
      u.uAspect.value.set(w / h, 1);
      u.uPxPerH.value = h;
      mesh.scale.set(width, width * (h / w), 1);
      mesh.visible = true;
    } catch (err) {
      console.warn("[titlecard] failed", err);
    }
  })();
  void ready;

  return {
    root,
    setOpacity(o) {
      opacity = Math.max(0, Math.min(1, o));
      mat.uniforms.uOpacity.value = opacity;
      root.visible = opacity > 0.002;
    },
    update(dt, elapsed) {
      t = typeof elapsed === "number" ? elapsed : t + dt;
      mat.uniforms.uTime.value = t;
      // gentle parallax drift: slow sway + breathing, relative to the root's own transform
      drift.position.set(Math.sin(t * 0.21) * 0.22, Math.cos(t * 0.17) * 0.14, Math.sin(t * 0.13) * 0.3);
      drift.rotation.set(Math.sin(t * 0.15) * 0.012, Math.sin(t * 0.19) * 0.03, Math.sin(t * 0.11) * 0.006);
    },
    dispose() {
      disposed = true;
      geo.dispose();
      mat.dispose();
      tex?.dispose();
    },
  };
}

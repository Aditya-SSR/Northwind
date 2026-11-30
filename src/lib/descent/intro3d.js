import * as THREE from "three";
import { FontLoader } from "three/addons/loaders/FontLoader.js";
import { mergeGeometries, toCreasedNormals } from "three/addons/utils/BufferGeometryUtils.js";
import { assetUrl } from "./assets";

/**
 * The 3D intro header: real extruded Monument Extended letters that the camera flies THROUGH.
 *
 *   const intro = await createIntro3D();
 *   scene.add(intro.root);             // root sits where the camera starts; the camera looks down its local -Z
 *   intro.update(dt, elapsed);         // idle float, travelling light, shader time
 *   intro.setProgress(0..1);           // intro progress (credit reveal, light fade)
 *   intro.layout                       // { startZ, endZ, lines: [{ id, z, y, size, ... }] } (root-local)
 *   intro.dispose();
 *
 * Layout (root-local, camera at the origin looking down -Z):
 *   line 1 "EXPERIENCE THE"   nearest, slightly above the flight axis
 *   line 2 "STORY OF FLIGHT"  further, slightly below the axis (scaled so both lines read the same size head-on)
 *   credit "A LYNX PRODUCTION" furthest, small, wide tracking, on the axis
 * Every letter sits at its own small depth offset (and is scaled by the same factor so the head-on poster stays
 * perfectly regular) which gives true parallax once the camera moves.
 *
 * One merged mesh + one material per line (3 draw calls). The material is MeshPhysicalMaterial patched with a tiny
 * shader hook: per-letter reveal (credit), letter float, orange bevel emissive and an orange accent for "LYNX".
 */

const FONT_URL = "/fonts/monument-extended.typeface-v1.json";
const ORANGE = new THREE.Color(0xff5a00);

// geometry (all in em; one em = the line's font size)
const DEPTH = 0.3;
const BEVEL_T = 0.022;
const BEVEL_S = 0.02;
const CURVE_SEGMENTS = 10;

/** apparent width of a title line, as a fraction of its distance from the camera (frame width is ~1.0-1.1 x distance) */
const TITLE_W = 0.7;
const CREDIT_W = 0.172;

export const INTRO_LAYOUT = {
  d1: 60, // distance of line 1 from the start camera
  d2: 80,
  d3: 125,
  yApp: 0.056, // line centres at +/- yApp * D above/below the flight axis (title)
  creditY: -0.004,
};

let fontPromise = null;
function loadFontJson() {
  if (!fontPromise) {
    fontPromise = fetch(assetUrl(FONT_URL))
      .then((r) => {
        if (!r.ok) throw new Error(`typeface HTTP ${r.status}`);
        return r.json();
      })
      .catch((err) => {
        fontPromise = null;
        throw err;
      });
  }
  return fontPromise;
}

/* -------------------------------------------------------------------------- */
/* Material                                                                    */
/* -------------------------------------------------------------------------- */

function makeMaterial({ edge = 1, accent = 0 } = {}) {
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0xf1eee8),
    metalness: 0.22,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.14,
    envMapIntensity: 0.8,
  });
  const uniforms = {
    uTime: { value: 0 },
    uReveal: { value: 1 },
    uStag: { value: 0.55 },
    uPush: { value: 0 },
    uBob: { value: 0.0 },
    uEdge: { value: edge },
    uEdgeCol: { value: ORANGE.clone() },
    uAccent: { value: accent },
    uAccentCol: { value: new THREE.Color(0xff5a00) },
    uGlint: { value: 0 },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        attribute vec3 aC; attribute vec2 aI;
        uniform float uTime, uReveal, uStag, uPush, uBob;
        varying vec3 vObjN; varying float vAcc; varying float vRev;`
      )
      .replace(
        "#include <begin_vertex>",
        /* glsl */ `#include <begin_vertex>
        vObjN = normal; vAcc = aI.y;
        float rv = clamp((uReveal - aI.x * uStag) / max(1.0 - uStag, 0.001), 0.0, 1.0);
        rv = rv * rv * (3.0 - 2.0 * rv);
        vRev = rv;
        transformed = aC + (transformed - aC) * rv;
        transformed.z -= (1.0 - rv) * uPush;
        transformed.z += sin(uTime * 0.45 + aI.x * 11.0) * uBob;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        /* glsl */ `#include <common>
        uniform float uEdge, uAccent, uGlint; uniform vec3 uEdgeCol, uAccentCol;
        varying vec3 vObjN; varying float vAcc; varying float vRev;`
      )
      .replace(
        "#include <color_fragment>",
        /* glsl */ `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, uAccentCol * 0.72, vAcc * uAccent);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        /* glsl */ `#include <emissivemap_fragment>
        float edgeM = 1.0 - abs(vObjN.z);
        float ring = smoothstep(0.18, 0.62, edgeM);
        totalEmissiveRadiance += uEdgeCol * ring * uEdge * (0.55 + 0.9 * vAcc);
        totalEmissiveRadiance += uAccentCol * vAcc * uAccent * 0.1;
        totalEmissiveRadiance += vec3(1.0, 0.9, 0.78) * (vRev * (1.0 - vRev) * 6.0 + uGlint * ring * 0.4);`
      );
  };
  return mat;
}

/* -------------------------------------------------------------------------- */
/* Letter geometry                                                             */
/* -------------------------------------------------------------------------- */

function makeLetterFactory(font) {
  const cache = new Map();
  const factory = (ch) => {
    if (cache.has(ch)) return cache.get(ch);
    const shapes = font.generateShapes(ch, 1);
    let g = new THREE.ExtrudeGeometry(shapes, {
      depth: DEPTH,
      steps: 1,
      curveSegments: CURVE_SEGMENTS,
      bevelEnabled: true,
      bevelThickness: BEVEL_T,
      bevelSize: BEVEL_S,
      bevelOffset: -BEVEL_S,
      bevelSegments: 2,
    });
    g.deleteAttribute("uv");
    const smooth = toCreasedNormals(g, THREE.MathUtils.degToRad(16));
    g.dispose();
    g = smooth;
    cache.set(ch, g);
    return g;
  };
  factory.dispose = () => {
    cache.forEach((g) => g.dispose());
    cache.clear();
  };
  return factory;
}

/**
 * One merged mesh for a line of text.
 * `D` = distance of the line plane from the camera, `yApp` = apparent vertical position (fraction of D),
 * `widthApp` = apparent ink width (fraction of D).
 */
function buildLine({ data, letterOf, text, D, yApp, widthApp, track, wordTrack, stagger, accentWord, phase }) {
  const res = data.resolution;
  const cap = (data.capHeight || 700) / res;
  const chars = Array.from(text);
  const items = [];
  let pen = 0;
  for (const ch of chars) {
    const g = data.glyphs[ch];
    if (!g) continue;
    items.push({ ch, x: pen, g });
    pen += g.ha / res + track + (ch === " " ? wordTrack : 0);
  }
  const ink = items.filter((it) => it.ch !== " ");
  const minX = ink[0].x + ink[0].g.x_min / res;
  const maxX = ink[ink.length - 1].x + ink[ink.length - 1].g.x_max / res;
  const widthEm = maxX - minX;
  const cx = (minX + maxX) / 2;
  const S = (widthApp * D) / widthEm;
  const yLine = yApp * D;

  // which letters are the accent word
  const accentSet = new Set();
  if (accentWord) {
    const at = text.indexOf(accentWord);
    if (at >= 0) {
      let idx = 0;
      for (let i = 0; i < chars.length; i++) {
        if (chars[i] === " ") continue;
        if (i >= at && i < at + accentWord.length) accentSet.add(idx);
        idx++;
      }
    }
  }

  const geos = [];
  const _b = new THREE.Box3();
  const _c = new THREE.Vector3();
  const nInk = ink.length;
  items.forEach((it) => {
    if (it.ch === " ") return;
    const i = geos.length;
    const unit = letterOf(it.ch);
    const dz = stagger * (0.6 * Math.sin(i * 0.55 + phase) + 0.4 * Math.sin(i * 1.31 + 1 + phase));
    const k = (D + dz) / D;
    const g = unit.clone();
    const pos = g.attributes.position;
    const X = (it.x - cx) * S;
    const Yb = yLine - (cap / 2) * S;
    for (let v = 0; v < pos.count; v++) {
      const gx = pos.getX(v);
      const gy = pos.getY(v);
      const gz = pos.getZ(v) - DEPTH / 2;
      pos.setXYZ(v, k * (X + S * gx), k * (Yb + S * gy) - yLine, k * (-D + S * gz) + D);
    }
    pos.needsUpdate = true;
    g.computeBoundingBox();
    _b.copy(g.boundingBox);
    _b.getCenter(_c);
    const n = pos.count;
    const aC = new Float32Array(n * 3);
    const aI = new Float32Array(n * 2);
    const idxN = nInk > 1 ? i / (nInk - 1) : 0;
    const acc = accentSet.has(i) ? 1 : 0;
    for (let v = 0; v < n; v++) {
      aC[v * 3] = _c.x;
      aC[v * 3 + 1] = _c.y;
      aC[v * 3 + 2] = _c.z;
      aI[v * 2] = idxN;
      aI[v * 2 + 1] = acc;
    }
    g.setAttribute("aC", new THREE.BufferAttribute(aC, 3));
    g.setAttribute("aI", new THREE.BufferAttribute(aI, 2));
    geos.push(g);
  });
  const merged = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());
  merged.computeBoundingSphere();
  return { geometry: merged, size: S, yLine, D, widthEm, letters: nInk };
}

/* -------------------------------------------------------------------------- */

export async function createIntro3D() {
  const data = await loadFontJson();
  const font = new FontLoader().parse(data);
  const letterOf = makeLetterFactory(font);
  const L = INTRO_LAYOUT;

  const root = new THREE.Group();
  root.name = "intro3d";

  const specs = [
    { id: "line1", text: "EXPERIENCE THE", D: L.d1, yApp: +L.yApp, widthApp: TITLE_W, track: 0.12, wordTrack: 0.02, stagger: 2.6, phase: 0.3, edge: 1, accent: 0 },
    { id: "line2", text: "STORY OF FLIGHT", D: L.d2, yApp: -L.yApp, widthApp: TITLE_W, track: 0.12, wordTrack: 0.02, stagger: 3.2, phase: 2.1, edge: 1, accent: 0 },
    {
      id: "credit",
      text: "A LYNX PRODUCTION",
      D: L.d3,
      yApp: L.creditY,
      widthApp: CREDIT_W,
      track: 0.45,
      wordTrack: 0.45,
      stagger: 2.4,
      phase: 4.0,
      edge: 0.8,
      accent: 1,
      accentWord: "LYNX",
    },
  ];

  const lines = [];
  const disposables = [];
  for (const sp of specs) {
    const built = buildLine({ data, letterOf, ...sp });
    const material = makeMaterial({ edge: sp.edge, accent: sp.accent });
    if (sp.id === "credit") {
      material.userData.uniforms.uReveal.value = 0;
      material.userData.uniforms.uPush.value = 26;
    }
    material.userData.uniforms.uBob.value = 0.35;
    const mesh = new THREE.Mesh(built.geometry, material);
    mesh.position.set(0, built.yLine, -built.D);
    mesh.frustumCulled = false;
    mesh.name = sp.id;
    root.add(mesh);
    disposables.push(built.geometry, material);
    lines.push({ id: sp.id, mesh, material, z: -built.D, y: built.yLine, size: built.size, D: built.D, phase: sp.phase });
  }
  // the unit letter geometries were only templates
  letterOf.dispose();

  /* ---- lights (local to the camera start) ---- */
  const frontFill = new THREE.DirectionalLight(0xfff6ec, 2.4);
  frontFill.position.set(-26, 32, 60);
  frontFill.target.position.set(0, 0, -80);
  const kicker = new THREE.DirectionalLight(0xff7a3a, 2.0);
  kicker.position.set(14, -46, 22);
  kicker.target.position.set(0, 0, -80);
  const glide = new THREE.PointLight(0xfff2e0, 0, 90, 1.6);
  glide.position.set(0, 4, -40);
  root.add(frontFill, frontFill.target, kicker, kicker.target, glide);

  let introP = 0;
  const api = {
    root,
    lines,
    layout: {
      startZ: 0,
      endZ: -(L.d3 + 6),
      d1: L.d1,
      d2: L.d2,
      d3: L.d3,
      lines: lines.map((l) => ({ id: l.id, z: l.z, y: l.y, size: l.size })),
    },
    setProgress(p) {
      introP = Math.min(1, Math.max(0, p));
    },
    update(dt, t) {
      for (const l of lines) {
        const u = l.material.userData.uniforms;
        u.uTime.value = t;
        // slow idle drift (rotation), a few hundredths of a radian at most
        l.mesh.rotation.y = Math.sin(t * 0.21 + l.phase) * 0.012;
        l.mesh.rotation.x = Math.sin(t * 0.17 + l.phase * 1.7) * 0.004;
        l.mesh.rotation.z = Math.sin(t * 0.13 + l.phase * 0.6) * 0.0025;
      }
      // the travelling light glides along the lines (slow, so it reads as a sheen, not a flicker)
      const s = (t * 0.085) % 1;
      const u = s * 1.7 - 0.35;
      const a = lines[0].D;
      glide.position.set((u * 2 - 1) * a * 0.42, 3.5 * Math.sin(t * 0.7), -a + 12);
      const fade = 1 - THREE.MathUtils.smoothstep(introP, 0.88, 1.0);
      glide.intensity = 48 * fade * Math.sin(Math.PI * Math.min(1, Math.max(0, u))) ;
      frontFill.intensity = 2.4 * fade;
      kicker.intensity = 2.0 * fade;
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
      glide.dispose();
      frontFill.dispose();
      kicker.dispose();
    },
  };

  api.setCreditReveal = (v) => {
    lines[2].material.userData.uniforms.uReveal.value = Math.min(1, Math.max(0, v));
  };
  api.setGlint = (v) => {
    for (const l of lines) l.material.userData.uniforms.uGlint.value = v;
  };
  return api;
}

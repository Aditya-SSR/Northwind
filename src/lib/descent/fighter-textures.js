import * as THREE from "three";
import { Z_NOSE, Z_AFT } from "./fighter-geometry";

/* Canvas-generated surface detail: colour (hull, graphite panels, orange accents)
 * + bump (panel lines). No text, no insignia. */

const HULL = "#e3e6ea";
const GRAPHITE = "#2a2e35";
const ORANGE = "#ff5a00";

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w, h, draw, { srgb = true, repeat = false } = {}) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

function palette(bump) {
  return bump
    ? { base: "#808080", line: "#1c1c1c", soft: "#5a5a5a", graphite: "#808080", orange: "#808080", fillDark: "#707070" }
    : { base: HULL, line: "#868c96", soft: "#b9bec6", graphite: GRAPHITE, orange: ORANGE, fillDark: "#cfd3da" };
}

function speckle(ctx, w, h, rand, n, a) {
  for (let i = 0; i < n; i++) {
    const g = rand() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${g},${g},${g},${a * rand()})`;
    ctx.fillRect(rand() * w, rand() * h, 1 + rand() * 2, 1 + rand() * 2);
  }
}

/* --------------------------------- fuselage -------------------------------- */

function drawFuselage(ctx, w, h, kind, bump) {
  const P = palette(bump);
  const rand = rng(kind === "top" ? 11 : 23);
  const X = (z) => ((Z_NOSE - z) / (Z_NOSE - Z_AFT)) * w;
  const Y = (v) => v * h;
  ctx.fillStyle = kind === "belly" && !bump ? "#d3d7de" : P.base;
  ctx.fillRect(0, 0, w, h);
  if (!bump) speckle(ctx, w, h, rand, 9000, 0.05);

  // radome
  ctx.fillStyle = P.graphite;
  ctx.fillRect(0, 0, X(3.78), h);
  if (!bump) {
    const g = ctx.createLinearGradient(X(3.78), 0, X(3.3), 0);
    g.addColorStop(0, "rgba(42,46,53,0.55)");
    g.addColorStop(1, "rgba(42,46,53,0)");
    ctx.fillStyle = g;
    ctx.fillRect(X(3.78), 0, X(3.3) - X(3.78), h);
  }

  // aft heat zone
  if (!bump) {
    const g = ctx.createLinearGradient(X(-3.4), 0, X(-4.8), 0);
    g.addColorStop(0, "rgba(42,46,53,0)");
    g.addColorStop(1, kind === "belly" ? "rgba(42,46,53,0.95)" : "rgba(42,46,53,0.78)");
    ctx.fillStyle = g;
    ctx.fillRect(X(-3.4), 0, w - X(-3.4), h);
  }

  // chine edge bands
  if (!bump) {
    ctx.fillStyle = "rgba(160,166,176,0.35)";
    ctx.fillRect(X(3.7), 0, w - X(3.7), Y(0.035));
    ctx.fillRect(X(3.7), Y(0.965), w - X(3.7), Y(0.035));
  }

  const line = (x0, y0, x1, y1, lw = 2, col = P.line) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  const rect = (z0, z1, v0, v1, lw = 2, col = P.line, r = 6) => {
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.roundRect(X(z0), Y(v0), X(z1) - X(z0), Y(v1) - Y(v0), r);
    ctx.stroke();
  };

  // transverse seams
  const seams = kind === "top"
    ? [3.78, 3.3, 0.75, 0.25, -0.55, -1.35, -2.1, -2.9, -3.65, -4.35]
    : [3.78, 3.0, 1.6, 0.95, -1.5, -2.4, -3.3, -4.1];
  seams.forEach((z) => line(X(z), Y(0.035), X(z), Y(0.965), z === 3.78 ? 3 : 2));
  // longitudinal seams
  [0.14, 0.86].forEach((v) => line(X(3.7), Y(v), X(-4.8), Y(v), 2));
  if (kind === "top") {
    [0.3, 0.7].forEach((v) => line(X(0.75), Y(v), X(-4.8), Y(v), 2));
    // centre spine plate
    rect(-1.35, -4.35, 0.43, 0.57, 2, P.line, 8);
    // access panels, deterministic
    for (let zz = -1.4; zz > -4.3; zz -= 0.72) {
      for (const [v0, v1] of [[0.16, 0.28], [0.32, 0.41], [0.59, 0.68], [0.72, 0.84]]) {
        if (rand() < 0.35) continue;
        const z1 = zz - 0.45 - rand() * 0.2;
        rect(zz - 0.06, z1, v0 + 0.01, v1 - 0.01, 2, P.line, 8);
        if (!bump && rand() < 0.3) {
          ctx.fillStyle = "rgba(42,46,53,0.9)";
          ctx.beginPath();
          ctx.roundRect(X(zz - 0.06), Y(v0 + 0.01), X(z1) - X(zz - 0.06), Y(v1 - 0.01) - Y(v0 + 0.01), 8);
          ctx.fill();
        }
        // fastener dots
        if (!bump) {
          ctx.fillStyle = "rgba(90,96,106,0.7)";
          for (let k = 0; k < 6; k++) {
            ctx.fillRect(X(zz - 0.1 - k * 0.07), Y(v0 + 0.02), 2.5, 2.5);
            ctx.fillRect(X(zz - 0.1 - k * 0.07), Y(v1 - 0.02), 2.5, 2.5);
          }
        }
      }
    }
    // cooling vent slits behind the canopy
    for (let k = 0; k < 9; k++) {
      const z = 0.55 - k * 0.055;
      ctx.fillStyle = bump ? "#303030" : P.graphite;
      ctx.fillRect(X(z) - 1, Y(0.4), 3, Y(0.2));
    }
    // orange accents: spine marker + nose chine ticks
    ctx.fillStyle = P.orange;
    ctx.fillRect(X(-3.05), Y(0.485), X(-3.5) - X(-3.05), Y(0.03));
    ctx.fillRect(X(3.05), Y(0.055), X(2.7) - X(3.05), Y(0.016));
    ctx.fillRect(X(3.05), Y(0.929), X(2.7) - X(3.05), Y(0.016));
  } else {
    // weapons bays
    rect(0.9, -1.45, 0.36, 0.64, 3, P.line, 10);
    line(X(0.9), Y(0.5), X(-1.45), Y(0.5), 2);
    line(X(-0.3), Y(0.36), X(-0.3), Y(0.64), 2);
    rect(0.85, 0.15, 0.2, 0.3, 2, P.line, 6);
    rect(0.85, 0.15, 0.7, 0.8, 2, P.line, 6);
    rect(-2.2, -3.2, 0.3, 0.7, 2, P.line, 10);
    // flank detail: low panels, gills and sensor windows
    for (const v of [0.07, 0.93]) {
      [[3.0, 1.9], [1.7, 0.5], [0.3, -1.0], [-1.2, -2.5], [-2.7, -4.0]].forEach(([a, b]) => {
        rect(a, b, v - 0.045, v + 0.045, 2, P.line, 8);
        if (!bump) {
          ctx.fillStyle = "rgba(42,46,53,0.28)";
          ctx.beginPath();
          ctx.roundRect(X(a), Y(v - 0.045), X(b) - X(a), Y(0.09), 8);
          ctx.fill();
        }
      });
    }
    if (!bump) {
      const g = ctx.createLinearGradient(0, Y(0.5), 0, 0);
      g.addColorStop(0, "rgba(42,46,53,0)");
      g.addColorStop(1, "rgba(42,46,53,0.18)");
      ctx.fillStyle = g;
      ctx.fillRect(X(3.7), 0, w - X(3.7), Y(0.5));
      const g2 = ctx.createLinearGradient(0, Y(0.5), 0, h);
      g2.addColorStop(0, "rgba(42,46,53,0)");
      g2.addColorStop(1, "rgba(42,46,53,0.18)");
      ctx.fillStyle = g2;
      ctx.fillRect(X(3.7), Y(0.5), w - X(3.7), h - Y(0.5));
    }
    if (!bump) {
      ctx.fillStyle = P.orange;
      ctx.fillRect(X(0.9) - 1, Y(0.4), 7, Y(0.2));
      ctx.fillStyle = "rgba(42,46,53,0.85)";
      ctx.fillRect(X(-0.28), Y(0.37), X(-1.43) - X(-0.28), Y(0.26));
    }
  }
}

/* ---------------------------------- foils ---------------------------------- */

function drawFoil(ctx, w, h, kind, bump) {
  const P = palette(bump);
  const rand = rng(kind === "wing" ? 5 : kind === "tail" ? 9 : 14);
  // canvas x = span (root 0 .. tip 1) ; canvas y = chord (LE 0 .. TE 1)  [flipY handled: v up]
  const X = (u) => u * w;
  const Y = (v) => (1 - v) * h;
  ctx.fillStyle = P.base;
  ctx.fillRect(0, 0, w, h);
  if (!bump) speckle(ctx, w, h, rand, 5000, 0.05);

  const line = (u0, v0, u1, v1, lw = 2) => {
    ctx.strokeStyle = P.line;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(X(u0), Y(v0));
    ctx.lineTo(X(u1), Y(v1));
    ctx.stroke();
  };
  // leading-edge graphite strip
  ctx.fillStyle = P.graphite;
  ctx.fillRect(0, Y(0.045), w, h * 0.045);
  // trailing-edge graphite strip
  ctx.fillRect(0, 0, w, h * 0.022);
  line(0, 0.045, 1, 0.045, 2);

  if (kind === "wing") {
    // leading-edge flap
    line(0.1, 0.2, 0.98, 0.2, 2);
    line(0.1, 0.2, 0.1, 0.045, 2);
    line(0.98, 0.2, 0.98, 0.045, 2);
    // flaperon + aileron (trailing edge)
    line(0.05, 0.72, 0.94, 0.72, 3);
    line(0.05, 0.72, 0.05, 1, 3);
    line(0.53, 0.72, 0.53, 1, 3);
    line(0.94, 0.72, 0.94, 1, 3);
    if (!bump) {
      ctx.fillStyle = "rgba(205,210,218,0.8)";
      ctx.fillRect(X(0.05), Y(1), X(0.89), h * 0.28);
      ctx.fillStyle = "rgba(42,46,53,0.9)";
      ctx.fillRect(X(0.05), Y(1), X(0.89), h * 0.025);
    }
    // actuator fairings & seams
    [0.18, 0.3, 0.42, 0.65, 0.8].forEach((u) => line(u, 0.2, u, 0.72, 1.5));
    line(0.0, 0.45, 1, 0.45, 1.5);
    // orange accent near tip
    if (!bump) {
      ctx.fillStyle = P.orange;
      ctx.fillRect(X(0.955), Y(0.7), X(0.03), h * 0.5);
      ctx.fillRect(X(0.12), Y(0.725), X(0.06), h * 0.012);
    }
  } else if (kind === "tail") {
    line(0.0, 0.72, 1, 0.72, 2);
    line(0.0, 0.3, 0.9, 0.3, 1.5);
    [0.25, 0.5, 0.75].forEach((u) => line(u, 0.045, u, 0.72, 1.5));
    if (!bump) {
      ctx.fillStyle = "rgba(42,46,53,0.9)";
      ctx.fillRect(0, Y(0.72), w * 0.12, h * 0.28 - 4); // pivot fairing region
      ctx.fillStyle = P.orange;
      ctx.fillRect(X(0.9), Y(0.95), X(0.1), h * 0.9); // tip band
    }
  } else {
    line(0.0, 0.7, 1, 0.7, 2);
    [0.3, 0.6].forEach((u) => line(u, 0.045, u, 0.7, 1.5));
    if (!bump) {
      ctx.fillStyle = P.orange;
      ctx.fillRect(X(0.93), Y(0.9), X(0.07), h * 0.2);
    }
  }
}

/* ------------------------------- side bodies -------------------------------- */

function drawPod(ctx, w, h, bump) {
  const P = palette(bump);
  const rand = rng(31);
  // u (canvas x) = along z (lip -> aft); v (canvas y) = ring position, 8 points
  ctx.fillStyle = P.base;
  ctx.fillRect(0, 0, w, h);
  if (!bump) speckle(ctx, w, h, rand, 5000, 0.05);
  const U = (u) => u * w;
  const V = (v) => (1 - v) * h;
  ctx.fillStyle = P.graphite;
  ctx.fillRect(0, 0, U(0.022), h); // lip
  if (!bump) {
    const g = ctx.createLinearGradient(U(0.022), 0, U(0.12), 0);
    g.addColorStop(0, "rgba(42,46,53,0.7)");
    g.addColorStop(1, "rgba(42,46,53,0)");
    ctx.fillStyle = g;
    ctx.fillRect(U(0.022), 0, U(0.1), h);
    // aft graphite heat zone
    const g2 = ctx.createLinearGradient(U(0.82), 0, U(1), 0);
    g2.addColorStop(0, "rgba(42,46,53,0)");
    g2.addColorStop(1, "rgba(42,46,53,0.75)");
    ctx.fillStyle = g2;
    ctx.fillRect(U(0.82), 0, w - U(0.82), h);
  }
  ctx.strokeStyle = P.line;
  ctx.lineWidth = 2;
  [0.2, 0.34, 0.5, 0.64, 0.78, 0.9].forEach((u) => {
    ctx.beginPath();
    ctx.moveTo(U(u), 0);
    ctx.lineTo(U(u), h);
    ctx.stroke();
  });
  [1 / 8, 2 / 8, 3 / 8, 4 / 8, 5 / 8, 6 / 8, 7 / 8].forEach((v) => {
    ctx.beginPath();
    ctx.moveTo(U(0.05), V(v));
    ctx.lineTo(w, V(v));
    ctx.stroke();
  });
  if (!bump) {
    // outward face accents (face between ring points 3-4 -> v in [3/8,4/8])
    ctx.fillStyle = P.orange;
    ctx.fillRect(U(0.3), V(3.5 / 8), U(0.05), 3);
  }
}

/* -------------------------------- public API -------------------------------- */

export function makeFighterTextures() {
  const tex = {
    topMap: canvasTexture(2048, 512, (c, w, h) => drawFuselage(c, w, h, "top", false)),
    topBump: canvasTexture(2048, 512, (c, w, h) => drawFuselage(c, w, h, "top", true), { srgb: false }),
    bellyMap: canvasTexture(2048, 512, (c, w, h) => drawFuselage(c, w, h, "belly", false)),
    bellyBump: canvasTexture(2048, 512, (c, w, h) => drawFuselage(c, w, h, "belly", true), { srgb: false }),
    wingMap: canvasTexture(1024, 512, (c, w, h) => drawFoil(c, w, h, "wing", false)),
    wingBump: canvasTexture(1024, 512, (c, w, h) => drawFoil(c, w, h, "wing", true), { srgb: false }),
    tailMap: canvasTexture(512, 512, (c, w, h) => drawFoil(c, w, h, "tail", false)),
    tailBump: canvasTexture(512, 512, (c, w, h) => drawFoil(c, w, h, "tail", true), { srgb: false }),
    stabMap: canvasTexture(512, 256, (c, w, h) => drawFoil(c, w, h, "stab", false)),
    stabBump: canvasTexture(512, 256, (c, w, h) => drawFoil(c, w, h, "stab", true), { srgb: false }),
    podMap: canvasTexture(2048, 256, (c, w, h) => drawPod(c, w, h, false)),
    podBump: canvasTexture(2048, 256, (c, w, h) => drawPod(c, w, h, true), { srgb: false }),
  };

  // engine casing windows (alpha test): white = metal, black = open
  tex.windows = canvasTexture(
    512,
    256,
    (c, w, h) => {
      c.fillStyle = "#fff";
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#000";
      const n = 8;
      for (let i = 0; i < n; i++) {
        const x = (i + 0.14) * (w / n);
        c.beginPath();
        c.roundRect(x, h * 0.16, (w / n) * 0.72, h * 0.68, 14);
        c.fill();
      }
    },
    { srgb: false, repeat: true }
  );

  // emissive ramp along a lathe (v: 0 forward -> 1 aft)
  tex.glowRamp = canvasTexture(
    4,
    256,
    (c, w, h) => {
      const g = c.createLinearGradient(0, h, 0, 0);
      g.addColorStop(0, "#000");
      g.addColorStop(0.45, "#1a0600");
      g.addColorStop(0.8, "#a33a00");
      g.addColorStop(1, "#ff6a10");
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
    },
    { srgb: true }
  );

  // spinner spiral
  tex.spinner = canvasTexture(256, 64, (c, w, h) => {
    c.fillStyle = "#d9dce0";
    c.fillRect(0, 0, w, h);
    c.fillStyle = ORANGE;
    c.beginPath();
    c.moveTo(0, h);
    c.lineTo(w * 0.1, h);
    c.lineTo(w * 0.28, 0);
    c.lineTo(w * 0.18, 0);
    c.closePath();
    c.fill();
    c.fillStyle = "#b9bdc3";
    c.fillRect(0, 0, w, 3);
  });
  tex.spinner.wrapS = THREE.RepeatWrapping;

  // combustor liner perforations
  tex.dots = canvasTexture(
    128,
    128,
    (c, w, h) => {
      c.fillStyle = "#1a0500";
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#ff7a20";
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          c.beginPath();
          c.arc((x + 0.5 + (y % 2) * 0.5) * (w / 4), (y + 0.5) * (h / 4), 6, 0, Math.PI * 2);
          c.fill();
        }
      }
    },
    { srgb: true, repeat: true }
  );

  tex.list = Object.values(tex).filter((t) => t && t.isTexture);
  return tex;
}

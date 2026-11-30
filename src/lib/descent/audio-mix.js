// The sound map of the descent: PURE functions of progress (no WebAudio in here), so the
// mix can be inspected / tested without a browser.
//
// Every layer has a keyframe table [progress, level 0..1]. Between keys the level is linear;
// the engine smooths the result with setTargetAtTime, so nothing ever steps (scrubbing, flings
// and reversing all land smoothly).
//
// Key times follow lib/descent/acts.js:
//   intro 0-.15  earth .15-.24  rocket .24-.40  atmo .40-.50  fighter .50-.66
//   descent .66-.72  airliner .72-.88  finale .88-1 (NORTHWIND at ~.915)

import { MAX_SPEED } from "./acts";

export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** linear interpolation through [[p, v], ...] (clamped at both ends) */
export function keyed(keys, p) {
  if (p <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [p1, v1] = keys[i];
    if (p <= p1) {
      const [p0, v0] = keys[i - 1];
      return p1 === p0 ? v1 : v0 + (v1 - v0) * ((p - p0) / (p1 - p0));
    }
  }
  return keys[keys.length - 1][1];
}

/** where the final "NORTHWIND AEROSPACE" chord / impact lands */
export const REVEAL_P = 0.915;

// ---------------------------------------------------------------------------------------------
// MUSIC (generative score in A minor, ~62 BPM; see audio-music.js)
// ---------------------------------------------------------------------------------------------
const K = {
  // sub drone: always there, the floor of the whole score
  sub: [
    [0, 0.5],
    [0.15, 0.62],
    [0.3, 0.75],
    [0.4, 0.8],
    [0.5, 0.55],
    [0.62, 0.7],
    [0.72, 0.45],
    [0.88, 0.5],
    [0.915, 0.9],
    [0.97, 0.5],
    [1, 0.3],
  ],
  // warm organ-like pad
  pad: [
    [0, 0.34],
    [0.05, 0.42],
    [0.15, 0.62],
    [0.24, 0.78],
    [0.3, 0.7],
    [0.36, 0.9],
    [0.4, 0.62],
    [0.5, 0.5],
    [0.62, 0.78],
    [0.66, 0.55],
    [0.72, 0.7],
    [0.88, 0.7],
    [0.912, 0.4],
    [0.925, 0.0],
    [1, 0.0],
  ],
  // pad filter cutoff in Hz (dark in space, opens up, warm gold in the descent)
  padCut: [
    [0, 420],
    [0.15, 800],
    [0.24, 1300],
    [0.36, 2300],
    [0.4, 1000],
    [0.5, 1300],
    [0.62, 2100],
    [0.66, 1700],
    [0.72, 2700],
    [0.88, 2400],
    [0.915, 3400],
  ],
  // slow arpeggio ostinato (restrained at first, blooms in the calm airliner act)
  arp: [
    [0, 0],
    [0.05, 0.0],
    [0.09, 0.25],
    [0.15, 0.5],
    [0.24, 0.62],
    [0.32, 0.38],
    [0.4, 0.22],
    [0.44, 0.32],
    [0.5, 0.42],
    [0.56, 0.18],
    [0.64, 0.24],
    [0.68, 0.42],
    [0.72, 0.68],
    [0.8, 0.74],
    [0.88, 0.78],
    [0.905, 0.4],
    [0.915, 0.0],
    [0.95, 0.0],
    [1, 0.0],
  ],
  // soft low heartbeat percussion: only during the engine acts (rocket, fighter)
  perc: [
    [0, 0],
    [0.27, 0],
    [0.31, 0.2],
    [0.345, 0.75],
    [0.395, 0.85],
    [0.43, 0.0],
    [0.5, 0],
    [0.525, 0.5],
    [0.575, 0.9],
    [0.635, 0.75],
    [0.68, 0.0],
    [1, 0],
  ],
  // choir-like swells ("ahh" formant saws) at the big moments
  choir: [
    [0, 0],
    [0.07, 0.0],
    [0.14, 0.5],
    [0.19, 0.18],
    [0.24, 0.05],
    [0.29, 0.25],
    [0.345, 0.85],
    [0.4, 0.4],
    [0.46, 0.1],
    [0.54, 0.22],
    [0.62, 0.7],
    [0.67, 0.2],
    [0.72, 0.0],
    [0.8, 0.3],
    [0.88, 0.55],
    [0.915, 0.95],
    [0.96, 0.5],
    [1, 0.0],
  ],
  // glassy high shimmer
  shimmer: [
    [0, 0.6],
    [0.1, 0.9],
    [0.15, 0.6],
    [0.24, 0.3],
    [0.4, 0.1],
    [0.5, 0.15],
    [0.7, 0.3],
    [0.88, 0.4],
    [0.915, 0.9],
    [0.97, 0.5],
    [1, 0.35],
  ],
};

// ---------------------------------------------------------------------------------------------
// SFX
// ---------------------------------------------------------------------------------------------
const S = {
  // rocket: felt through the hull (sub rumble), rises as we approach, then roars when exposed
  rocketSub: [
    [0.13, 0],
    [0.19, 0.12],
    [0.24, 0.32],
    [0.3, 0.42],
    [0.345, 0.95],
    [0.4, 0.85],
    [0.44, 0.2],
    [0.48, 0],
  ],
  rocketRoar: [
    [0.2, 0],
    [0.24, 0.08],
    [0.3, 0.22],
    [0.36, 0.9],
    [0.395, 0.92],
    [0.425, 0.25],
    [0.46, 0],
  ],
  // throttle: brightness of the roar (0 = muffled, 1 = full open)
  throttle: [
    [0.2, 0.1],
    [0.3, 0.25],
    [0.36, 1.0],
    [0.4, 0.95],
    [0.46, 0.4],
  ],
  // atmosphere
  reentry: [
    [0.4, 0],
    [0.43, 0.45],
    [0.47, 0.8],
    [0.5, 0.55],
    [0.54, 0.25],
    [0.58, 0],
  ],
  wind: [
    [0.4, 0],
    [0.45, 0.25],
    [0.5, 0.5],
    [0.56, 0.72],
    [0.63, 0.78],
    [0.66, 0.5],
    [0.72, 0.34],
    [0.8, 0.24],
    [0.88, 0.2],
    [0.915, 0.18],
    [0.96, 0.1],
    [1, 0.05],
  ],
  windCut: [
    [0.4, 300],
    [0.5, 700],
    [0.6, 1500],
    [0.66, 1100],
    [0.72, 700],
    [0.88, 520],
    [1, 400],
  ],
  whistle: [
    [0.45, 0],
    [0.5, 0.22],
    [0.58, 0.5],
    [0.64, 0.5],
    [0.68, 0.2],
    [0.72, 0],
  ],
  // fighter
  afterburner: [
    [0.535, 0],
    [0.565, 0.9],
    [0.6, 1.0],
    [0.635, 0.9],
    [0.665, 0.1],
    [0.69, 0],
  ],
  contrail: [
    [0.5, 0],
    [0.53, 0.32],
    [0.6, 0.42],
    [0.66, 0.3],
    [0.7, 0],
  ],
  fighterWhine: [
    [0.52, 0],
    [0.555, 0.4],
    [0.6, 0.5],
    [0.65, 0.2],
    [0.68, 0],
  ],
  // airliner turbofan
  fanTone: [
    [0.7, 0],
    [0.74, 0.35],
    [0.8, 0.85],
    [0.865, 0.9],
    [0.9, 0.3],
    [0.93, 0],
  ],
  fanBroad: [
    [0.7, 0],
    [0.75, 0.3],
    [0.8, 0.55],
    [0.87, 0.5],
    [0.91, 0.2],
    [0.95, 0],
  ],
  // finale
  airy: [
    [0.9, 0],
    [0.935, 0.45],
    [0.97, 0.6],
    [1, 0.5],
  ],
};

/** blade-pass fundamental of the turbofan in Hz: spools up while the nacelle is revealed (0.73-0.80) */
export const fanFreq = (p) => 360 + 330 * smooth(0.73, 0.8, p);

/**
 * One-shots fired when progress crosses a threshold. `up` fires going forward, `down` going back
 * (optional). Hysteresis + the engine's cool-down prevent double firing around a threshold.
 */
export const ONESHOTS = [
  { at: 0.045, up: ["titleWhoosh", 0.55, 1.0] }, // the 3D title letters pass the camera
  { at: 0.105, up: ["titleWhoosh", 0.38, 1.35] }, // "A LYNX PRODUCTION"
  { at: 0.3, up: ["throttleThump", 0.9], music: "shimmer" }, // throttle-up as the skin dissolves
  { at: 0.405, up: ["atmoPlunge", 0.7] }, // the plunge into the atmosphere
  { at: 0.52, up: ["flyby", 0.75] }, // the camera catches the fighter
  { at: 0.555, up: ["afterburnerLight", 0.85], music: "shimmer" }, // afterburner lights
  { at: 0.675, up: ["fighterAway", 0.7] }, // the fighter streaks away
  { at: 0.735, up: ["softWhoosh", 0.3], music: "shimmer" }, // the nacelle dissolves
  { at: REVEAL_P, up: ["impact", 0.85], down: ["reverseSuck", 0.4], music: "reveal" }, // NORTHWIND AEROSPACE
];

/**
 * Target level of every layer for progress `p`.
 * @param p        smoothed experience progress 0..1
 * @param speedN   |dp/dt| / MAX_SPEED (smoothed), ~1 at the guided speed limit
 * @param bed      true -> only the very soft ambient bed (static fallback hero / after the pin)
 */
export function computeMix(p, speedN = 0, bed = false) {
  if (bed) p = 1;
  const afterPin = p >= 0.9995;
  const finale = p >= REVEAL_P;
  const introMask = smooth(0.0, 0.03, p) * (1 - smooth(0.12, 0.155, p));
  const airMask = smooth(0.4, 0.5, p) * (1 - smooth(0.9, 0.96, p));
  const sn = Math.min(1.6, Math.max(0, speedN));

  const rocketRoar = keyed(S.rocketRoar, p);
  const afterburner = keyed(S.afterburner, p);
  const fanTone = keyed(S.fanTone, p);
  const loud = Math.max(rocketRoar, afterburner, fanTone * 0.8, keyed(S.reentry, p) * 0.7);

  // before the reveal the "final" layer is silent; at p >= REVEAL_P it is on (hit envelope in the music engine)
  const finalChord = finale ? 1 : 0;
  // whole music bus: ducks under loud sfx, settles to a very soft bed (about -18 dB) after the pin
  const bedGain = bed ? 0.13 : 1 - 0.87 * smooth(0.965, 1.0, p);
  const duck = 1 - 0.3 * loud;

  return {
    p,
    bed,
    afterPin,
    music: {
      master: bedGain * duck,
      // the owner's clip ducks harder under the engines (-5 dB at full roar)
      duck: 1 - 0.45 * loud,
      sub: keyed(K.sub, p),
      pad: keyed(K.pad, p),
      padCut: keyed(K.padCut, p),
      arp: keyed(K.arp, p),
      perc: keyed(K.perc, p),
      choir: keyed(K.choir, p),
      shimmer: keyed(K.shimmer, p),
      final: finalChord,
      // fraction of the ostinato that is audible: brightens with progress
      arpBright: 0.25 + 0.55 * smooth(0.0, 0.88, p),
    },
    sfx: {
      rocketSub: keyed(S.rocketSub, p),
      rocketRoar,
      throttle: keyed(S.throttle, p),
      reentry: keyed(S.reentry, p),
      wind: keyed(S.wind, p) * (0.8 + 0.2 * Math.min(1.5, sn)),
      windCut: keyed(S.windCut, p),
      whistle: keyed(S.whistle, p),
      afterburner,
      contrail: keyed(S.contrail, p),
      fighterWhine: keyed(S.fighterWhine, p),
      fanTone,
      fanBroad: keyed(S.fanBroad, p),
      fanFreq: fanFreq(p),
      // finale riser: builds into the NORTHWIND reveal, cut when it lands
      riser: finale ? 0 : smooth(0.878, REVEAL_P, p),
      riserPos: smooth(0.878, REVEAL_P, p),
      airy: keyed(S.airy, p),
      // speed-driven whoosh: strong while the intro letters rush past, subtle in the air acts
      whoosh: sn * (0.55 * introMask + 0.12 * airMask),
      whooshCut: 500 + 1400 * Math.min(1, sn),
      // slow stereo drift around the engine during the orbit
      pan: 0.55 * Math.sin(((p - 0.8) / 0.08) * Math.PI) * smooth(0.79, 0.81, p) * (1 - smooth(0.87, 0.89, p)),
    },
  };
}

/** speed normaliser */
export const speedNorm = (dpdt) => Math.abs(dpdt) / MAX_SPEED;

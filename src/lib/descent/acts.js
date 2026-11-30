// Single source of truth for the descent's timing.
// `from`/`to` are fractions (0..1) of the pinned descent (the SMOOTHED progress
// that the director writes to descentStore.progress, not raw scroll).
// All performance numbers are fictional/illustrative.

export const ACTS = [
  // black space + stars; the camera flies through the 3D intro header (title, then the credit line)
  { id: "intro", from: 0.0, to: 0.15 },
  // camera pushes toward Earth; the rocket is seen climbing slowly away from it
  { id: "earth", from: 0.15, to: 0.24 },
  // camera arrives, the rocket's motion eases to a stop, skin dissolves, title card
  { id: "rocket", from: 0.24, to: 0.4, title: "NX-X1", engine: "Aurora" },
  // rocket leaves; plunge into the atmosphere (black -> blue, clouds2-style cloud decks)
  { id: "atmo", from: 0.4, to: 0.5 },
  // fighter in motion with a contrail; camera closes in; skin dissolves; title card
  { id: "fighter", from: 0.5, to: 0.66, title: "NX-F120", engine: "Tempest" },
  // fighter streaks away; warm thick air; airliner appears above the clouds
  { id: "descent", from: 0.66, to: 0.72 },
  // approach the airliner, nacelle dissolves, title card, orbit
  { id: "airliner", from: 0.72, to: 0.88, title: "NX-900", engine: "NX-900" },
  // airliner carries on; camera drops through the clouds; NORTHWIND AEROSPACE;
  // black letterbox bars lift; canvas fades to the Vanta sky
  { id: "finale", from: 0.88, to: 1.0 },
];

// [progress, altitude in km] keyframes for the altitude bar (linear between).
export const ALTITUDE_KEYS = [
  [0.0, 420],
  [0.15, 408],
  [0.24, 380],
  [0.4, 260],
  [0.5, 110],
  [0.58, 42],
  [0.66, 18],
  [0.72, 12],
  [0.88, 10.6],
  [1.0, 3],
];

export const clamp01 = (x) => Math.min(1, Math.max(0, x));

/** 0..1 progress inside the named act for global progress `p`. */
export function actProgress(id, p) {
  const a = ACTS.find((x) => x.id === id);
  if (!a) return 0;
  return clamp01((p - a.from) / (a.to - a.from));
}

export function altitudeAt(p) {
  for (let i = 1; i < ALTITUDE_KEYS.length; i++) {
    const [p1, a1] = ALTITUDE_KEYS[i];
    const [p0, a0] = ALTITUDE_KEYS[i - 1];
    if (p <= p1) return a0 + (a1 - a0) * clamp01((p - p0) / (p1 - p0));
  }
  return ALTITUDE_KEYS[ALTITUDE_KEYS.length - 1][1];
}

/** Total pinned scroll length in viewport heights. */
export const DESCENT_SCROLL_VH = 14;

/**
 * Scroll pacing. No matter how fast the user scrolls, displayed progress may
 * never advance faster than MAX_SPEED (progress units per second), and the
 * scroll position is "leashed" so it can't run further than LEASH ahead of /
 * behind the displayed progress. A full descent therefore takes at least
 * MIN_DURATION_SEC even if the user flings the wheel.
 */
export const MIN_DURATION_SEC = 95;
export const MAX_SPEED = 1 / MIN_DURATION_SEC;
export const LEASH = 0.035;

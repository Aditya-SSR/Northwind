// Generative score for the descent: slow, vast, soothing; original composition (A minor, ~62 BPM).
//
//   sub drone     sine + soft triangle, follows the chord roots
//   pad           organ-like: detuned saws + sines through a slow low-pass (cutoff opens with the story)
//   ostinato      slow soft pluck arpeggio (6/8-ish feel on eighths) through a dotted delay + hall
//   heartbeat     low sub pulse, only while the engines are exposed (rocket, fighter)
//   choir         "ahh" formant saws that swell at the big moments
//   shimmer       glassy high partials
//   final chord   A major add9 "lift" that blooms exactly at the NORTHWIND reveal and settles into the bed
//
// Every layer sits behind a level GainNode driven by computeMix (smooth, scroll-linked).
// Notes are scheduled on a beat clock a little ahead of time; a layer that is silent schedules nothing.

import { mtof, rand, biquad, gainNode, lfo, ease, makeReverb } from "./audio-util";

export const BPM = 62;
export const BEAT = 60 / BPM;
const STEP = BEAT / 2; // eighth note
const CHORD_STEPS = 16; // two bars of 4/4 per chord
const LOOKAHEAD = 0.4;

// the progression (Am9 - Fmaj7 - C/G - Dm9), then round again
const CHORDS = [
  { pad: [45, 52, 57, 60, 64, 71], arp: [57, 60, 64, 69, 72, 76], choir: [57, 64, 69, 72], bass: 55 },
  { pad: [41, 48, 57, 60, 64, 69], arp: [53, 57, 60, 65, 69, 72], choir: [57, 60, 65, 69], bass: 43.65 },
  { pad: [43, 48, 55, 59, 64, 67], arp: [55, 60, 64, 67, 72, 76], choir: [55, 60, 64, 67], bass: 49 },
  { pad: [38, 45, 50, 57, 60, 64], arp: [57, 62, 64, 69, 74, 76], choir: [57, 62, 64, 69], bass: 55 },
];
// the resolution: A major add9, open voicing (the "major lift")
const FINAL = [45, 52, 57, 61, 64, 69, 71, 81];

// ostinato: index into chord.arp for each of the 8 eighth-notes of a bar, and how "essential" each step is (0 = always)
const ARP_PATTERN = [0, 2, 3, 5, 3, 2, 4, 2];
const ARP_RANK = [0, 0.55, 0.25, 0.7, 0.1, 0.6, 0.35, 0.75];
// heartbeat: [step in the bar, velocity]
const HEART = [
  [0, 1.0],
  [3, 0.42],
  [4, 0.75],
  [7, 0.3],
];

// static trims per layer (the mix curves in audio-mix.js carry the dynamics)
const TRIM = { sub: 0.06, pad: 0.22, arp: 0.25, perc: 0.46, choir: 0.88, shimmer: 0.015, final: 0.12 };

export function createMusic(ctx, out, noise) {
  const bus = gainNode(ctx, 1); // levels.master: ducking + bed
  bus.connect(out);
  const mix = gainNode(ctx, 1); // all layers sum here
  const dryOut = gainNode(ctx, 1);
  mix.connect(dryOut).connect(bus);

  const rev = makeReverb(ctx, 6.5, 5.5);
  const revSend = gainNode(ctx, 0.5);
  mix.connect(revSend).connect(rev.input);
  const revOut = gainNode(ctx, 0.85);
  rev.output.connect(revOut).connect(bus);
  // direct send for layers that want to be (almost) all wet
  const wetIn = gainNode(ctx, 1);
  wetIn.connect(rev.input);

  /** a layer = tone chain -> hit (one-shot envelope, default 1) -> level (continuous mix curve) -> mix */
  const layer = (trim) => {
    const input = gainNode(ctx, 1);
    const hit = gainNode(ctx, 1);
    const level = gainNode(ctx, 0);
    const t = gainNode(ctx, trim);
    input.connect(hit).connect(level).connect(t).connect(mix);
    return { input, hit, level, trim: t };
  };

  // ---- sub drone ----
  const sub = layer(TRIM.sub);
  const subFilter = biquad(ctx, "lowpass", 240, 0.5);
  subFilter.connect(sub.input);
  const subTrem = gainNode(ctx, 0.85);
  subTrem.connect(subFilter);
  lfo(ctx, 0.06, 0.15, subTrem.gain);
  const subOsc = ctx.createOscillator();
  subOsc.type = "sine";
  subOsc.frequency.value = CHORDS[0].bass;
  const subOsc2 = ctx.createOscillator();
  subOsc2.type = "triangle";
  subOsc2.frequency.value = CHORDS[0].bass * 2;
  const sub2g = gainNode(ctx, 0.22);
  subOsc.connect(subTrem);
  subOsc2.connect(sub2g).connect(subTrem);
  subOsc.start();
  subOsc2.start();

  // ---- pad ----
  const pad = layer(TRIM.pad);
  const padFilter = biquad(ctx, "lowpass", 600, 0.35);
  padFilter.connect(pad.input);
  lfo(ctx, 0.045, 140, padFilter.detune); // slow breathing of the filter (cents)

  function startChord(chord, t, first) {
    const attack = first ? 1.4 : 2.8;
    const dur = CHORD_STEPS * STEP;
    const release = 3;
    chord.pad.forEach((n) => {
      const f = mtof(n);
      const vg = gainNode(ctx, 0);
      vg.gain.setValueAtTime(0, t);
      vg.gain.linearRampToValueAtTime(1, t + attack);
      vg.gain.setValueAtTime(1, t + dur);
      vg.gain.linearRampToValueAtTime(0, t + dur + release);
      const parts = [
        ["sawtooth", f, -7, 0.12],
        ["sawtooth", f, 7, 0.12],
        ["sine", f, 0, 0.22],
        ["sine", f * 2, 0, 0.05],
      ];
      parts.forEach(([type, freq, det, g]) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        o.detune.value = det;
        const og = gainNode(ctx, g);
        o.connect(og).connect(vg);
        o.start(t);
        o.stop(t + dur + release + 0.1);
      });
      vg.connect(padFilter);
    });
  }

  // ---- ostinato ----
  const arp = layer(TRIM.arp);
  const arpFilter = biquad(ctx, "lowpass", 2500, 0.5);
  arpFilter.connect(arp.input);
  const dly = ctx.createDelay(1);
  dly.delayTime.value = BEAT * 0.75; // dotted eighth
  const dlyFb = gainNode(ctx, 0.4);
  const dlyTone = biquad(ctx, "lowpass", 2200, 0.5);
  const dlyOut = gainNode(ctx, 0.45); // echoes sit under the dry notes
  arp.trim.connect(dly); // fed after level + trim so the echoes follow the layer and scale with it
  dly.connect(dlyTone).connect(dlyFb).connect(dly);
  dlyTone.connect(dlyOut).connect(mix);
  dlyOut.connect(wetIn);

  function pluck(freq, t, vel) {
    const o1 = ctx.createOscillator();
    o1.type = "sine";
    o1.frequency.value = freq;
    const o2 = ctx.createOscillator();
    o2.type = "triangle";
    o2.frequency.value = freq * 2;
    o2.detune.value = 4;
    const o3 = ctx.createOscillator();
    o3.type = "sine";
    o3.frequency.value = freq * 4.01; // a hint of bell
    const g = gainNode(ctx, 0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel, t + 0.008);
    g.gain.setTargetAtTime(0, t + 0.008, 0.5);
    const g2 = gainNode(ctx, 0.3);
    const g3 = gainNode(ctx, 0.06);
    o1.connect(g);
    o2.connect(g2).connect(g);
    o3.connect(g3).connect(g);
    g.connect(arpFilter);
    [o1, o2, o3].forEach((o) => {
      o.start(t);
      o.stop(t + 3);
    });
  }

  // ---- heartbeat ----
  const perc = layer(TRIM.perc);
  const percFilter = biquad(ctx, "lowpass", 190, 0.7);
  percFilter.connect(perc.input);

  function kick(t, vel) {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(100, t);
    o.frequency.exponentialRampToValueAtTime(41, t + 0.15);
    const g = gainNode(ctx, 0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel, t + 0.006);
    g.gain.setTargetAtTime(0, t + 0.006, 0.17);
    o.connect(g).connect(percFilter);
    o.start(t);
    o.stop(t + 1.2);
    // soft skin
    const n = ctx.createBufferSource();
    n.buffer = noise.pink;
    const ng = gainNode(ctx, 0);
    ng.gain.setValueAtTime(0, t);
    ng.gain.linearRampToValueAtTime(vel * 0.5, t + 0.004);
    ng.gain.setTargetAtTime(0, t + 0.004, 0.025);
    n.connect(ng).connect(percFilter);
    n.start(t, rand(0, 3));
    n.stop(t + 0.25);
  }

  // ---- choir ----
  const choir = layer(TRIM.choir);
  const choirSum = gainNode(ctx, 1);
  choirSum.connect(choir.input);
  const choirIn = gainNode(ctx, 0.25);
  [
    [650, 1.0],
    [1080, 0.5],
    [2650, 0.22],
  ].forEach(([f, g]) => {
    const bp = biquad(ctx, "bandpass", f, 5);
    const bg = gainNode(ctx, g * 2.2);
    choirIn.connect(bp).connect(bg).connect(choirSum);
  });
  const breath = ctx.createBufferSource();
  breath.buffer = noise.pink;
  breath.loop = true;
  breath.start(0, rand(0, 3));
  const breathBp = biquad(ctx, "bandpass", 2400, 1);
  const breathG = gainNode(ctx, 0.05);
  breath.connect(breathBp).connect(breathG).connect(choirSum);
  const choirOscs = [];
  const vib = ctx.createOscillator();
  vib.frequency.value = 5.3;
  const vibG = gainNode(ctx, 8);
  vib.connect(vibG);
  vib.start();
  for (let i = 0; i < 8; i++) {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = mtof(CHORDS[0].choir[i % 4]);
    o.detune.value = i < 4 ? -6 : 6;
    vibG.connect(o.detune);
    const og = gainNode(ctx, 0.25);
    o.connect(og).connect(choirIn);
    o.start();
    choirOscs.push(o);
  }

  // ---- shimmer ----
  const shim = layer(TRIM.shimmer);
  [880, 1318.5, 1975.5, 2637].forEach((f, i) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = f;
    const g = gainNode(ctx, 0.5);
    lfo(ctx, 0.11 + i * 0.06, 0.45, g.gain);
    o.connect(g).connect(shim.input);
    o.start();
  });
  shim.trim.connect(wetIn);

  // ---- the final chord ----
  const fin = layer(TRIM.final);
  const finFilter = biquad(ctx, "lowpass", 3600, 0.4);
  finFilter.connect(fin.input);
  lfo(ctx, 0.07, 120, finFilter.detune);
  FINAL.forEach((n) => {
    const f = mtof(n);
    const vg = gainNode(ctx, n > 75 ? 0.3 : 1);
    [
      ["sawtooth", -5, 0.1],
      ["sawtooth", 5, 0.1],
      ["sine", 0, 0.24],
    ].forEach(([type, det, g]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.detune.value = det;
      const og = gainNode(ctx, g);
      o.connect(og).connect(vg);
      o.start();
    });
    vg.connect(finFilter);
  });

  // ---- scheduler ----
  let started = false;
  let nextTime = 0;
  let step = 0;
  let lv = null; // latest levels (read when notes are scheduled)

  function scheduleStep(i, t) {
    const chord = CHORDS[Math.floor(i / CHORD_STEPS) % CHORDS.length];
    const s = i % CHORD_STEPS;
    if (s === 0) {
      startChord(chord, t, i === 0);
      ease(subOsc.frequency, chord.bass, t, 0.6);
      ease(subOsc2.frequency, chord.bass * 2, t, 0.6);
      choirOscs.forEach((o, k) => ease(o.frequency, mtof(chord.choir[k % 4]), t, 0.4));
    }
    if (!lv) return;
    const bar = s % 8;
    // ostinato
    const a = lv.arp;
    if (a > 0.02) {
      const vel = Math.min(1, a * 1.5 - ARP_RANK[bar] * 0.5) * (bar === 0 ? 1 : 0.8);
      if (vel > 0.05) pluck(mtof(chord.arp[ARP_PATTERN[bar]]), t + rand(0, 0.012), vel * 0.5);
    }
    // heartbeat
    if (lv.perc > 0.03) {
      for (const [hs, hv] of HEART) if (hs === bar) kick(t, hv * 0.9);
    }
  }

  return {
    input: mix,
    bus,
    layers: { sub, pad, arp, perc, choir, shimmer: shim, final: fin },

    /** apply the target levels (called ~20x per second; everything eases, nothing steps) */
    update(m, now) {
      lv = m;
      ease(bus.gain, m.master, now, 0.5);
      ease(sub.level.gain, m.sub, now, 0.7);
      ease(pad.level.gain, m.pad, now, 0.8);
      ease(padFilter.frequency, m.padCut, now, 0.7);
      ease(arp.level.gain, m.arp, now, 0.6);
      ease(arpFilter.frequency, 900 + 5200 * m.arpBright, now, 0.7);
      ease(perc.level.gain, m.perc, now, 0.35);
      ease(choir.level.gain, m.choir, now, 0.9);
      ease(shim.level.gain, m.shimmer, now, 1.0);
      // the final chord lands fast but leaves gently
      const up = m.final > fin.level.gain.value;
      ease(fin.level.gain, m.final, now, up ? 0.06 : 0.9);
    },

    /** schedule notes up to LOOKAHEAD seconds ahead of `now` (audio clock) */
    tick(now) {
      if (!started) {
        started = true;
        nextTime = now + 0.08;
      }
      if (nextTime < now - 0.1) nextTime = now + 0.05; // fell behind (long stall): resync, never burst
      while (nextTime < now + LOOKAHEAD) {
        scheduleStep(step, nextTime);
        step++;
        nextTime += STEP;
      }
    },

    /** NORTHWIND reveal: the final chord blooms (swell over its level) */
    reveal(t) {
      const g = fin.hit.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(0.0001, t);
      g.linearRampToValueAtTime(1.5, t + 0.12);
      g.setTargetAtTime(0.85, t + 0.15, 1.6);
    },
    /** back before the reveal: the chord forgets its bloom */
    unreveal(t) {
      const g = fin.hit.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.setTargetAtTime(1, t + 0.1, 0.5);
    },

    /** glassy rising cluster (skin dissolves) */
    shimmerHit(t, vel = 1) {
      [81, 84, 88, 93, 96, 100].forEach((n, i) => {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = mtof(n);
        const g = gainNode(ctx, 0);
        const tt = t + i * 0.085;
        g.gain.setValueAtTime(0, tt);
        g.gain.linearRampToValueAtTime(0.085 * vel * (1 - i * 0.08), tt + 0.01);
        g.gain.setTargetAtTime(0, tt + 0.01, 0.55);
        o.connect(g);
        g.connect(wetIn);
        g.connect(mix);
        o.start(tt);
        o.stop(tt + 3.5);
      });
    },
  };
}

// Procedural sound effects for the descent (nothing is downloaded: noise buffers + filters + oscillators).
//
// Continuous layers (levels from audio-mix.js, follow progress, thrust and speed):
//   rocket     felt rumble (sub) -> heavy low-passed roar that opens with the throttle + crackle
//   air        wind rush (centre follows speed/altitude), reentry roar, high whistle, contrail hiss
//   fighter    afterburner roar (broadband + sub + buzz + crackle), turbine whine
//   airliner   turbofan: blade-pass tone with harmonics (spools up with the nacelle reveal) + broadband, slow orbit pan
//   finale     riser into the reveal, soft airy bed
//   whoosh     driven by how fast the progress is moving (intro letters rush past; fast flings)
// One-shots: title whooshes, throttle thump, atmosphere plunge, doppler fly-by, afterburner light, fighter away, impact.

import { rand, biquad, gainNode, lfo, ease, loopSource, makeReverb } from "./audio-util";

// static trims per layer
const T = {
  rocketSub: 0.085,
  rocketRoar: 0.52,
  reentry: 0.31,
  wind: 0.49,
  whistle: 0.28,
  afterburner: 0.46,
  contrail: 0.09,
  whine: 0.041,
  fanTone: 0.064,
  fanBroad: 0.4,
  riser: 0.21,
  airy: 0.28,
  whoosh: 0.22,
  crackle: 1.6,
};

export function createSfx(ctx, out, noise) {
  const bus = gainNode(ctx, 1);
  bus.connect(out);

  // every one-shot goes through this trim so a hit never jumps above the sustained mix
  const shotBus = gainNode(ctx, 0.62);
  shotBus.connect(bus);

  const rev = makeReverb(ctx, 3.2, 2.6);
  const revSend = gainNode(ctx, 0.2); // sustained layers feed a little of themselves to the hall
  rev.output.connect(bus);
  const revIn = rev.input;

  const pinkA = loopSource(ctx, noise.pink);
  const pinkB = loopSource(ctx, noise.pink);
  const whiteA = loopSource(ctx, noise.white);

  /** layer: tone chain -> level (mix curve) -> trim -> bus */
  const layer = (trim) => {
    const input = gainNode(ctx, 1);
    const level = gainNode(ctx, 0);
    const t = gainNode(ctx, trim);
    input.connect(level).connect(t).connect(bus);
    return { input, level, trim: t };
  };

  // ---------------- rocket ----------------
  const rSub = layer(T.rocketSub);
  const subTrem = gainNode(ctx, 0.8);
  subTrem.connect(rSub.input);
  lfo(ctx, 8.7, 0.18, subTrem.gain);
  lfo(ctx, 3.1, 0.1, subTrem.gain);
  [
    [38, 1],
    [51, 0.7],
    [76, 0.3],
  ].forEach(([f, g]) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = f;
    const og = gainNode(ctx, g);
    o.connect(og).connect(subTrem);
    o.start();
  });
  // rumble: very low-passed noise
  const rumbleLp = biquad(ctx, "lowpass", 90, 1.1);
  const rumbleG = gainNode(ctx, 1.6);
  pinkB.connect(rumbleLp).connect(rumbleG).connect(subTrem);

  const rRoar = layer(T.rocketRoar);
  const roarRough = gainNode(ctx, 0.85);
  roarRough.connect(rRoar.input);
  lfo(ctx, 7.3, 0.1, roarRough.gain);
  lfo(ctx, 13.7, 0.07, roarRough.gain);
  const roarLp = biquad(ctx, "lowpass", 250, 0.6);
  const roarLp2 = biquad(ctx, "lowpass", 600, 0.5);
  pinkA.connect(roarLp).connect(roarLp2).connect(roarRough);
  const roarMid = biquad(ctx, "bandpass", 950, 0.7);
  const roarMidG = gainNode(ctx, 0.0);
  pinkB.connect(roarMid).connect(roarMidG).connect(roarRough);
  rRoar.trim.connect(revSend);

  // ---------------- crackle (grains of filtered noise, shared by the rocket and the afterburner) ----------------
  const crackle = layer(T.crackle);
  const crackBp = biquad(ctx, "bandpass", 2600, 1.1);
  const crackGate = gainNode(ctx, 0);
  whiteA.connect(crackBp).connect(crackGate).connect(crackle.input);

  // ---------------- air ----------------
  const wind = layer(T.wind);
  const windBp = biquad(ctx, "bandpass", 400, 0.55);
  pinkA.connect(windBp).connect(wind.input);
  const reentry = layer(T.reentry);
  const reentryRough = gainNode(ctx, 0.8);
  reentryRough.connect(reentry.input);
  lfo(ctx, 11, 0.16, reentryRough.gain);
  const reentryLp = biquad(ctx, "lowpass", 650, 0.8);
  pinkB.connect(reentryLp).connect(reentryRough);
  const whistle = layer(T.whistle);
  const whistleBp = biquad(ctx, "bandpass", 3400, 14);
  lfo(ctx, 0.17, 380, whistleBp.frequency);
  whiteA.connect(whistleBp).connect(whistle.input);
  const contrail = layer(T.contrail);
  const contrailHp = biquad(ctx, "highpass", 6200, 0.6);
  const contrailLp = biquad(ctx, "lowpass", 14000, 0.5);
  whiteA.connect(contrailHp).connect(contrailLp).connect(contrail.input);
  const whoosh = layer(T.whoosh);
  const whooshBp = biquad(ctx, "bandpass", 700, 0.9);
  pinkB.connect(whooshBp).connect(whoosh.input);

  // ---------------- fighter ----------------
  const ab = layer(T.afterburner);
  const abRough = gainNode(ctx, 0.8);
  abRough.connect(ab.input);
  lfo(ctx, 31, 0.2, abRough.gain);
  lfo(ctx, 9, 0.08, abRough.gain);
  const abLp = biquad(ctx, "lowpass", 7000, 0.4);
  pinkA.connect(abLp).connect(abRough);
  const abBody = biquad(ctx, "bandpass", 620, 0.5);
  const abBodyG = gainNode(ctx, 0.95);
  whiteA.connect(abBody).connect(abBodyG).connect(abRough);
  const abSub = ctx.createOscillator();
  abSub.type = "sine";
  abSub.frequency.value = 62;
  const abSubG = gainNode(ctx, 0.28);
  abSub.connect(abSubG).connect(abRough);
  abSub.start();
  ab.trim.connect(revSend);
  const whine = layer(T.whine);
  const whineBp = biquad(ctx, "bandpass", 2300, 7);
  whineBp.connect(whine.input);
  const whineOscs = [2200, 3310].map((f, i) => {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = f;
    o.detune.value = i * 6;
    o.connect(whineBp);
    o.start();
    return o;
  });

  // ---------------- airliner: turbofan ----------------
  const fanPan = ctx.createStereoPanner();
  fanPan.connect(bus);
  const fanTone = gainNode(ctx, 0);
  const fanToneTrim = gainNode(ctx, T.fanTone);
  const fanAm = gainNode(ctx, 0.8);
  lfo(ctx, 26, 0.2, fanAm.gain); // shaft-rate buzz
  const fanLp = biquad(ctx, "lowpass", 5200, 0.5);
  fanAm.connect(fanLp).connect(fanTone).connect(fanToneTrim).connect(fanPan);
  const fanOscs = [];
  [
    [1, 1.0, 0],
    [1, 0.7, 5],
    [2, 0.55, 0],
    [3, 0.32, 0],
    [4, 0.16, 0],
  ].forEach(([h, g, det]) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.value = 400 * h;
    o.detune.value = det;
    const og = gainNode(ctx, g);
    o.connect(og).connect(fanAm);
    o.start();
    fanOscs.push([o, h]);
  });
  const fanBroad = gainNode(ctx, 0);
  const fanBroadTrim = gainNode(ctx, T.fanBroad);
  fanBroad.connect(fanBroadTrim).connect(fanPan);
  const fanBp = biquad(ctx, "bandpass", 900, 0.5);
  const fanLp2 = biquad(ctx, "lowpass", 3200, 0.5);
  pinkA.connect(fanBp).connect(fanLp2).connect(fanBroad);
  const fanLow = biquad(ctx, "lowpass", 240, 0.7);
  const fanLowG = gainNode(ctx, 0.45);
  pinkB.connect(fanLow).connect(fanLowG).connect(fanBroad);
  fanBroadTrim.connect(revSend);

  // ---------------- finale ----------------
  const riser = layer(T.riser);
  const riserBp = biquad(ctx, "bandpass", 400, 2.2);
  whiteA.connect(riserBp).connect(riser.input);
  const riserOsc = ctx.createOscillator();
  riserOsc.type = "sawtooth";
  riserOsc.frequency.value = 110;
  const riserLp = biquad(ctx, "lowpass", 1800, 0.6);
  const riserOscG = gainNode(ctx, 0.3);
  riserOsc.connect(riserLp).connect(riserOscG).connect(riser.input);
  riserOsc.start();
  riser.trim.connect(revSend);
  const airy = layer(T.airy);
  const airyLp = biquad(ctx, "lowpass", 1500, 0.5);
  const airyHp = biquad(ctx, "highpass", 180, 0.5);
  const airySwell = gainNode(ctx, 0.8);
  lfo(ctx, 0.09, 0.2, airySwell.gain);
  pinkB.connect(airyLp).connect(airyHp).connect(airySwell).connect(airy.input);
  airy.trim.connect(revSend);

  revSend.connect(revIn);

  // ---------------- crackle grains ----------------
  let crackNext = 0;
  let crackRate = 0; // grains per second, set by update()
  let crackAmp = 0;
  function scheduleCrackle(now) {
    if (crackRate < 1 || crackAmp < 0.02) {
      crackNext = now;
      return;
    }
    if (crackNext < now) crackNext = now;
    const horizon = now + 0.3;
    while (crackNext < horizon) {
      const t = crackNext;
      const a = crackAmp * Math.pow(Math.random(), 1.6);
      const d = rand(0.003, 0.02);
      crackBp.frequency.setValueAtTime(rand(1400, 5200), t);
      crackGate.gain.setValueAtTime(0, t);
      crackGate.gain.linearRampToValueAtTime(a, t + 0.0015);
      crackGate.gain.linearRampToValueAtTime(0, t + d);
      crackNext += -Math.log(1 - Math.random()) / crackRate; // Poisson arrivals
    }
  }

  // ---------------- one-shots ----------------
  const wet = (node, amount) => {
    const g = gainNode(ctx, amount);
    node.connect(g).connect(revIn);
  };

  /** filtered noise burst: freq glides f0 -> f1 (exponential) over `sweep` s; swell `a`, release time constant `rel/3` */
  function shot({ buf = noise.white, t, dur, type = "bandpass", f0, f1 = f0, sweep = dur, q = 1, a = 0.01, hold = 0, rel = 1, gain = 1, pan0, pan1, send = 0 }) {
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    const f = biquad(ctx, type, f0, q);
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + sweep);
    const g = gainNode(ctx, 0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + a);
    g.gain.setTargetAtTime(0, t + a + hold, rel / 3);
    s.connect(f).connect(g);
    let tail = g;
    if (pan0 !== undefined) {
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(pan0, t);
      p.pan.linearRampToValueAtTime(pan1 ?? pan0, t + dur);
      g.connect(p);
      tail = p;
    }
    tail.connect(shotBus);
    if (send) wet(tail, send);
    s.start(t, rand(0, 3));
    s.stop(t + dur);
  }
  function tone({ type = "sine", t, dur, f0, f1 = f0, sweep = 1, a = 0.01, tau = 0.5, gain = 1, send = 0 }) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
    const g = gainNode(ctx, 0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + a);
    g.gain.setTargetAtTime(0, t + a, tau);
    o.connect(g).connect(shotBus);
    if (send) wet(g, send);
    o.start(t);
    o.stop(t + dur);
  }

  const SHOTS = {
    // the 3D title letters sweep past the camera
    titleWhoosh(t, v = 1, pitch = 1) {
      shot({ t, dur: 3, f0: 260 * pitch, f1: 3200 * pitch, sweep: 1.7, q: 1.3, a: 0.9, rel: 1.5, gain: 0.5 * v, pan0: -0.55, pan1: 0.55, send: 0.3 });
      shot({ buf: noise.pink, t, dur: 3.2, type: "lowpass", f0: 380, f1: 1000, sweep: 1.8, q: 0.6, a: 0.8, rel: 1.8, gain: 0.45 * v });
      tone({ t, dur: 3, f0: 64, f1: 45, sweep: 2, a: 0.5, tau: 0.8, gain: 0.3 * v });
    },
    // the rocket throttles up
    throttleThump(t, v = 1) {
      tone({ t, dur: 4, f0: 96, f1: 34, sweep: 1.1, a: 0.008, tau: 0.6, gain: 0.95 * v, send: 0.2 });
      shot({ buf: noise.pink, t, dur: 3.2, type: "lowpass", f0: 950, f1: 120, sweep: 1.6, q: 0.7, a: 0.01, rel: 1.8, gain: 0.8 * v, send: 0.25 });
      shot({ t, dur: 1.4, f0: 1900, f1: 420, sweep: 0.9, q: 0.9, a: 0.006, rel: 0.7, gain: 0.25 * v });
    },
    // plunging into the atmosphere
    atmoPlunge(t, v = 1) {
      shot({ t, dur: 5, f0: 3300, f1: 340, sweep: 3, q: 1.1, a: 0.6, rel: 2.4, gain: 0.45 * v, pan0: -0.3, pan1: 0.3, send: 0.2 });
      tone({ t, dur: 5, f0: 60, f1: 32, sweep: 2.5, a: 0.7, tau: 1.1, gain: 0.55 * v });
    },
    // doppler pass: the camera catches the fighter, it rises, peaks, falls away
    flyby(t, v = 1) {
      const s = ctx.createBufferSource();
      s.buffer = noise.white;
      s.loop = true;
      const f = biquad(ctx, "bandpass", 480, 1.0);
      f.frequency.setValueAtTime(480, t);
      f.frequency.exponentialRampToValueAtTime(2900, t + 1.15);
      f.frequency.exponentialRampToValueAtTime(420, t + 3.6);
      const g = gainNode(ctx, 0);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.12 * v, t + 0.5);
      g.gain.linearRampToValueAtTime(0.85 * v, t + 1.15);
      g.gain.setTargetAtTime(0, t + 1.2, 0.7);
      const p = ctx.createStereoPanner();
      p.pan.setValueAtTime(-0.85, t);
      p.pan.linearRampToValueAtTime(0.85, t + 3.4);
      s.connect(f).connect(g).connect(p).connect(shotBus);
      wet(p, 0.25);
      s.start(t, rand(0, 3));
      s.stop(t + 4.6);
      // the turbine whine drops the moment it passes
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.setValueAtTime(1750, t);
      o.frequency.setValueAtTime(1750, t + 1.1);
      o.frequency.exponentialRampToValueAtTime(1180, t + 1.5);
      const ob = biquad(ctx, "bandpass", 1500, 6);
      const og = gainNode(ctx, 0);
      og.gain.setValueAtTime(0, t);
      og.gain.linearRampToValueAtTime(0.04 * v, t + 1.1);
      og.gain.setTargetAtTime(0, t + 1.2, 0.6);
      o.connect(ob).connect(og).connect(p);
      o.start(t);
      o.stop(t + 4.6);
    },
    // afterburner lights: a woomph
    afterburnerLight(t, v = 1) {
      shot({ buf: noise.pink, t, dur: 3, type: "lowpass", f0: 160, f1: 3400, sweep: 0.45, q: 0.8, a: 0.03, rel: 1.8, gain: 0.95 * v, send: 0.2 });
      tone({ t, dur: 3, f0: 78, f1: 33, sweep: 0.9, a: 0.015, tau: 0.5, gain: 0.8 * v });
    },
    // the fighter streaks away: receding doppler
    fighterAway(t, v = 1) {
      shot({ t, dur: 5, f0: 2800, f1: 320, sweep: 3.2, q: 1.0, a: 0.05, rel: 2.4, gain: 0.8 * v, pan0: 0.1, pan1: 0.95, send: 0.3 });
    },
    // gentle air-movement whoosh
    softWhoosh(t, v = 1) {
      shot({ t, dur: 3.5, f0: 380, f1: 2300, sweep: 1.8, q: 0.9, a: 0.7, rel: 1.4, gain: 0.5 * v, send: 0.3 });
    },
    // NORTHWIND AEROSPACE lands
    impact(t, v = 1) {
      tone({ t, dur: 7, f0: 68, f1: 26, sweep: 2.8, a: 0.005, tau: 1.0, gain: 1.0 * v, send: 0.25 });
      shot({ buf: noise.pink, t, dur: 4.5, type: "lowpass", f0: 2400, f1: 110, sweep: 2.2, q: 0.7, a: 0.005, rel: 2.4, gain: 1.0 * v, send: 0.5 });
      shot({ t, dur: 4.5, type: "highpass", f0: 1800, q: 0.5, a: 0.01, rel: 2.6, gain: 0.3 * v, send: 0.5 });
      tone({ t, dur: 7, f0: 34, a: 0.4, tau: 1.8, gain: 0.5 * v });
    },
    // going back before the reveal: a soft inverse swell
    reverseSuck(t, v = 1) {
      shot({ t, dur: 2.2, f0: 2500, f1: 300, sweep: 1.1, q: 1, a: 0.9, rel: 0.25, gain: 0.45 * v, send: 0.2 });
    },
  };

  return {
    bus,
    layers: { rSub, rRoar, crackle, wind, reentry, whistle, contrail, whoosh, ab, whine, riser, airy },
    fan: { tone: fanTone, broad: fanBroad },
    /** every layer's static trim node (calibration / tests) */
    trims: {
      rocketSub: rSub.trim, rocketRoar: rRoar.trim, crackle: crackle.trim, wind: wind.trim, reentry: reentry.trim,
      whistle: whistle.trim, contrail: contrail.trim, whoosh: whoosh.trim, afterburner: ab.trim, whine: whine.trim,
      fanTone: fanToneTrim, fanBroad: fanBroadTrim, riser: riser.trim, airy: airy.trim,
    },

    update(m, now) {
      ease(rSub.level.gain, m.rocketSub, now, 0.7);
      ease(rRoar.level.gain, m.rocketRoar, now, 0.5);
      const th = m.throttle;
      ease(roarLp.frequency, 150 + 1500 * th, now, 0.5);
      ease(roarLp2.frequency, 400 + 3000 * th, now, 0.5);
      ease(roarMidG.gain, 0.04 + 0.3 * th, now, 0.5);
      ease(reentry.level.gain, m.reentry, now, 0.8);
      ease(wind.level.gain, m.wind, now, 0.7);
      ease(windBp.frequency, m.windCut, now, 0.6);
      ease(whistle.level.gain, m.whistle, now, 0.7);
      ease(contrail.level.gain, m.contrail, now, 0.7);
      ease(ab.level.gain, m.afterburner, now, 0.4);
      ease(whine.level.gain, m.fighterWhine, now, 0.5);
      ease(whineOscs[0].frequency, 2000 + 700 * m.afterburner, now, 0.4);
      ease(whineOscs[1].frequency, 3000 + 1000 * m.afterburner, now, 0.4);
      ease(whineBp.frequency, 2100 + 600 * m.afterburner, now, 0.4);
      ease(fanTone.gain, m.fanTone, now, 0.6);
      ease(fanBroad.gain, m.fanBroad, now, 0.7);
      fanOscs.forEach(([o, h]) => ease(o.frequency, m.fanFreq * h, now, 0.25));
      ease(fanPan.pan, m.pan, now, 0.4);
      ease(riser.level.gain, m.riser, now, 0.25);
      ease(riserBp.frequency, 380 * Math.pow(14, m.riserPos), now, 0.2);
      ease(riserOsc.frequency, 110 * Math.pow(8, m.riserPos), now, 0.2);
      ease(riserLp.frequency, 700 + 3500 * m.riserPos, now, 0.2);
      ease(airy.level.gain, m.airy, now, 1.0);
      ease(whoosh.level.gain, m.whoosh, now, 0.25);
      ease(whooshBp.frequency, m.whooshCut, now, 0.2);
      // crackle follows the rocket roar and the afterburner
      const cl = Math.max(m.rocketRoar * 0.8, m.afterburner);
      crackRate = cl > 0.08 ? 5 + 30 * cl : 0;
      crackAmp = cl * 0.9;
      ease(crackle.level.gain, 1, now, 0.1);
    },

    tick(now) {
      scheduleCrackle(now);
    },

    oneShot(name, t, ...args) {
      const fn = SHOTS[name];
      if (fn) fn(t, ...args);
    },
  };
}

// Small WebAudio helpers shared by the score and the sound effects.

export const mtof = (n) => 440 * Math.pow(2, (n - 69) / 12);
export const rand = (a, b) => a + Math.random() * (b - a);

/** exponential approach: use for every live parameter change (never a hard set) */
export const ease = (param, value, now, tau) => param.setTargetAtTime(value, now, tau);

/** stereo white + pink noise loops (decorrelated L/R), normalised to a fixed RMS so layer levels are predictable */
export function makeNoiseBuffers(ctx, seconds = 5) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const white = ctx.createBuffer(2, len, sr);
  const pink = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const w = white.getChannelData(ch);
    const p = pink.getChannelData(ch);
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;
    let sw = 0,
      sp = 0;
    for (let i = 0; i < len; i++) {
      const n = Math.random() * 2 - 1;
      w[i] = n;
      // Paul Kellet's economy pink filter
      b0 = 0.99886 * b0 + n * 0.0555179;
      b1 = 0.99332 * b1 + n * 0.0750759;
      b2 = 0.969 * b2 + n * 0.153852;
      b3 = 0.8665 * b3 + n * 0.3104856;
      b4 = 0.55 * b4 + n * 0.5329522;
      b5 = -0.7616 * b5 - n * 0.016898;
      const v = b0 + b1 + b2 + b3 + b4 + b5 + b6 + n * 0.5362;
      b6 = n * 0.115926;
      p[i] = v;
      sw += n * n;
      sp += v * v;
    }
    const kw = 0.3 / Math.sqrt(sw / len);
    const kp = 0.3 / Math.sqrt(sp / len);
    for (let i = 0; i < len; i++) {
      w[i] *= kw;
      p[i] *= kp;
    }
  }
  return { white, pink };
}

/** a looping noise source (random start offset so layers sharing a buffer are not phase locked) */
export function loopSource(ctx, buffer) {
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  s.start(0, Math.random() * buffer.duration);
  return s;
}

/** biquad shortcut */
export function biquad(ctx, type, freq, q = 0.7, gain = 0) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

export function gainNode(ctx, v = 1) {
  const g = ctx.createGain();
  g.gain.value = v;
  return g;
}

/** low-frequency oscillator wired to an AudioParam: param = base + lfo * depth */
export function lfo(ctx, rate, depth, param, type = "sine") {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = rate;
  const g = ctx.createGain();
  g.gain.value = depth;
  o.connect(g).connect(param);
  o.start();
  return { osc: o, depth: g };
}

/** synthetic hall: decaying stereo noise that darkens over time (no file to download) */
export function makeReverb(ctx, seconds = 6, rt60 = 5) {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * seconds);
  const ir = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let lp = 0;
    const pre = Math.floor(sr * 0.022);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const n = Math.random() * 2 - 1;
      // the tail gets progressively darker (air absorption)
      const k = 0.55 - 0.5 * Math.min(1, t / (seconds * 0.8));
      lp += (n - lp) * k;
      const env = Math.exp((-6.9 * t) / rt60);
      const fadeIn = i < pre ? 0 : Math.min(1, (i - pre) / (sr * 0.02));
      d[i] = lp * env * fadeIn;
    }
  }
  const input = ctx.createGain();
  const conv = ctx.createConvolver();
  conv.buffer = ir;
  const hp = biquad(ctx, "highpass", 140, 0.6);
  const lpf = biquad(ctx, "lowpass", 7000, 0.6);
  const output = ctx.createGain();
  input.connect(conv);
  conv.connect(hp).connect(lpf).connect(output);
  return { input, output };
}

/** tanh soft clip curve: a hard guarantee that nothing leaves the engine above 0.95 */
export function softClipCurve(n = 2048, ceiling = 0.95) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(x * 1.2) * (ceiling / Math.tanh(1.2));
  }
  return c;
}

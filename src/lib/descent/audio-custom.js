// Player for the owner-supplied music clip (public/audio/custom-music.mp3 + custom-music.json).
//
// The clip plays forward in REAL TIME (independent of scroll speed) and is steered by progress:
//
//   start     when sound is enabled: p < 0.3 -> from 0, 0.3..0.85 -> from loopStart, >= 0.85 -> from climaxFrom (4 s fade-in)
//   loop      while p < climaxTriggerProgress: when the playhead nears loopEnd it crossfades (equal power, `crossfade` s)
//             back to loopStart, so slow scrollers get an endless, seamless sustain
//   climax    when p first reaches climaxTriggerProgress the music crossfades (3.5 s) into the final surge so that its first
//             peak (clip ~128.5 s) lands on the NORTHWIND reveal. `climaxFrom` (113 s) is the earliest entry; at the guided
//             pace the reveal is only ~6 s after the trigger, so the entry is moved forward to (128.5 s - time to reveal),
//             i.e. ~122 s, the quiet dip just before the build (entering at 113 would put the peak AFTER the website starts).
//             If the playhead is already inside the surge it just keeps going
//   back      p < climaxBackProgress after the climax started: crossfade back to the loop region (hysteresis)
//   out       p >= 0.995 (the website): fade out `fadeOut` s, sources stopped. p < 0.99 again: fades back in from the loop
//             region (no second climax until progress has dropped below the hysteresis point)
//
import { MAX_SPEED } from "./acts";

// Everything is gain automation (equal-power sin/cos curves), nothing steps.

const CURVE_N = 64;
const curves = { up: null, down: null };
function curve(dir) {
  if (!curves.up) {
    curves.up = new Float32Array(CURVE_N);
    curves.down = new Float32Array(CURVE_N);
    for (let i = 0; i < CURVE_N; i++) {
      const x = i / (CURVE_N - 1);
      curves.up[i] = Math.sin((x * Math.PI) / 2);
      curves.down[i] = Math.cos((x * Math.PI) / 2);
    }
  }
  return dir > 0 ? curves.up : curves.down;
}

/** equal-power fade of an AudioParam from its CURRENT value to `to` over `dur` s starting at `t` (no jump if re-targeted mid-fade) */
export function fadeParam(param, to, dur, t) {
  const from = param.value;
  param.cancelScheduledValues(t);
  param.setValueAtTime(from, t);
  if (Math.abs(to - from) < 1e-4 || dur <= 0.01) {
    param.setValueAtTime(to, t + Math.max(0.01, dur));
    return;
  }
  const c = curve(to > from ? 1 : -1);
  const arr = new Float32Array(CURVE_N);
  for (let i = 0; i < CURVE_N; i++) arr[i] = to > from ? from + (to - from) * c[i] : to + (from - to) * c[i];
  param.setValueCurveAtTime(arr, t, dur);
}

const REVEAL_P = 0.915; // NORTHWIND AEROSPACE appears (see audio-mix.js)
const SURGE_AT = 128.5; // clip second of the first surge peak (the RMS envelope peaks at ~129-137 s)

const DEFAULTS = {
  duration: 142.5,
  fadeIn: 4,
  fadeOut: 4,
  loopStart: 38,
  loopEnd: 88,
  crossfade: 5,
  climaxFrom: 113,
  climaxTriggerProgress: 0.85,
};

const clampN = (x, a, b) => Math.min(b, Math.max(a, x));

export function createCustomPlayer(ctx, buffer, metaIn, out) {
  const meta = { ...DEFAULTS, ...(metaIn || {}), duration: buffer.duration };
  const CLIMAX_BACK = meta.climaxTriggerProgress - 0.05;
  let armed = true; // climax allowed (false after re-entering the cinematic near the end, until p falls below CLIMAX_BACK)
  const OUT_AT = 0.995;
  const IN_AT = 0.99;

  const playerGain = ctx.createGain(); // whole-player fade (in / out at the pin)
  playerGain.gain.value = 1;
  playerGain.connect(out);

  let voices = []; // {src, gain, startT, offset, ending}
  let phase = "idle"; // idle | loop | climax | out
  let phaseBeforeOut = "loop";
  let outDoneAt = 0;
  let outStopped = false;
  let lastLog = null;
  let lastSwitch = -99; // dwell guard: a frantic scrub never stacks crossfades
  const events = []; // for tests: [time, text]
  const log = (t, text) => {
    events.push([+t.toFixed(2), text]);
    if (events.length > 200) events.shift();
    lastLog = text;
  };

  const posAt = (v, t) => v.offset + Math.max(0, t - v.startT);

  function startVoice(offset, t, fadeDur) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(playerGain);
    const o = Math.min(Math.max(0, offset), buffer.duration - 0.2);
    src.start(t, o);
    const v = { src, gain, startT: t, offset: o, ending: false, stopAt: Infinity };
    src.onended = () => {
      v.dead = true;
      try {
        gain.disconnect();
      } catch {
        /* already gone */
      }
      voices = voices.filter((x) => x !== v);
    };
    fadeParam(gain.gain, 1, fadeDur, t);
    voices.push(v);
    return v;
  }
  function fadeVoiceOut(v, t, dur) {
    fadeParam(v.gain.gain, 0, dur, t);
    v.ending = true;
    v.stopAt = t + dur + 0.05;
    try {
      v.src.stop(t + dur + 0.1);
    } catch {
      /* already stopped */
    }
  }
  /** equal-power crossfade: everything audible fades out while a new voice starts at `offset` */
  function crossTo(offset, t, dur, why) {
    voices.forEach((v) => {
      if (!v.ending) fadeVoiceOut(v, t, dur);
    });
    startVoice(offset, t, dur);
    lastSwitch = t;
    log(t, `${why}: -> ${offset.toFixed(1)}s (${dur}s xfade)`);
  }
  function stopAll(t) {
    voices.forEach((v) => {
      try {
        v.src.stop(t);
      } catch {
        /* already stopped */
      }
    });
  }

  /** where the surge is entered so that its peak lands on the reveal: SURGE_AT minus the (estimated) time left to the reveal */
  const surgeEntry = (p, v) => {
    const vv = Math.max(v || 0, MAX_SPEED * 0.4);
    const toReveal = Math.max(0, REVEAL_P - p) / vv;
    return clampN(SURGE_AT - toReveal, meta.climaxFrom, SURGE_AT - 2);
  };
  const startOffsetFor = (p, v) => (p < 0.3 ? 0 : p < meta.climaxTriggerProgress ? meta.loopStart : surgeEntry(p, v));

  return {
    meta,
    get phase() {
      return phase;
    },
    events,

    update(p, t, v = 0) {
      // ---- leaving / re-entering the cinematic (the website part is silent) ----
      if (phase !== "out" && p >= OUT_AT) {
        phaseBeforeOut = phase === "idle" ? "loop" : phase;
        phase = "out";
        fadeParam(playerGain.gain, 0, meta.fadeOut, t);
        outDoneAt = t + meta.fadeOut + 0.15;
        outStopped = false;
        log(t, `out (fade ${meta.fadeOut}s)`);
        return;
      }
      if (phase === "out") {
        if (p < IN_AT) {
          // back into the cinematic
          if (voices.length && !outStopped) {
            // the fade-out has not finished: swim back up
            phase = phaseBeforeOut;
            if (phase === "climax" && p >= REVEAL_P) {
              phase = "loop"; // the surge is over: carry on in the sustain region once the swim-up is done
              armed = false;
            }
            fadeParam(playerGain.gain, 1, 2.5, t);
            log(t, `in (cancelled out, ${phase})`);
          } else {
            playerGain.gain.cancelScheduledValues(t);
            playerGain.gain.setValueAtTime(1, t);
            // back into the cinematic: from the loop region (the surge already happened); climax re-arms below the hysteresis point
            const off = meta.loopStart;
            phase = "loop";
            armed = p < CLIMAX_BACK;
            startVoice(off, t + 0.02, meta.fadeIn);
            log(t, `in: start ${off}s (loop)`);
          }
        } else if (voices.length && !outStopped && t >= outDoneAt) {
          outStopped = true;
          stopAll(t);
          voices.forEach((v) => {
            v.ending = true;
          });
          log(t, "out done: sources stopped");
        }
        return;
      }

      // ---- first start ----
      if (phase === "idle") {
        const off = startOffsetFor(p, v);
        phase = p >= meta.climaxTriggerProgress ? "climax" : "loop";
        startVoice(off, t + 0.02, meta.fadeIn);
        log(t, `start ${off.toFixed(1)}s (${phase}, p=${p.toFixed(3)}, fade-in ${meta.fadeIn}s)`);
        return;
      }

      const live = voices.filter((v) => !v.ending);
      const lead = live[live.length - 1];

      if (!armed && p < CLIMAX_BACK) armed = true;
      if (phase === "loop") {
        if (armed && p >= meta.climaxTriggerProgress && t - lastSwitch > 2.5) {
          const pos = lead ? posAt(lead, t) : 0;
          const entry = surgeEntry(p, v);
          phase = "climax";
          if (!lead || pos < entry - 1) crossTo(entry, t + 0.02, 3.5, "climax");
          else log(t, `climax: continue at ${pos.toFixed(1)}s`);
          return;
        }
        // seamless loop for slow scrollers
        if (lead) {
          const ts = t + 0.05;
          const pos = posAt(lead, ts);
          if (pos >= meta.loopEnd - meta.crossfade && pos < meta.duration - 3 && live.length === 1) {
            const dur = Math.max(2, Math.min(meta.crossfade, meta.loopEnd - pos));
            crossTo(meta.loopStart, ts, dur, "loop");
          }
        } else {
          // nothing playing (clip ran out, or a crossfade finished into silence): restart in the loop region
          startVoice(meta.loopStart, t + 0.02, meta.fadeIn);
          log(t, "loop: restart");
        }
      } else if (phase === "climax") {
        if (p < CLIMAX_BACK && t - lastSwitch > 2.5) {
          phase = "loop";
          crossTo(meta.loopStart, t + 0.02, 4, "back to loop");
        }
      }
    },

    /** the user has not heard anything yet / dev tools */
    debug(t) {
      return {
        phase,
        gain: playerGain.gain.value,
        last: lastLog,
        voices: voices.map((v) => ({ pos: +posAt(v, t).toFixed(2), gain: +v.gain.gain.value.toFixed(3), ending: v.ending })),
      };
    },

    dispose() {
      stopAll(ctx.currentTime);
      voices = [];
      try {
        playerGain.disconnect();
      } catch {
        /* ignore */
      }
    },
  };
}

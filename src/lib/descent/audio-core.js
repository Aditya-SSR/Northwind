// The audio graph + the per-tick mixer. Works on any BaseAudioContext, so the exact same code runs
// live (AudioContext) and offline (OfflineAudioContext, used by the dev tests).
//
//   generative score ┐
//   custom music clip┤ (music bus)  ┐
//                    └──────────────┤
//   sfx bus ─────────────────────────┴─> cine gain (silent on the website) -> master -> compressor
//                                          -> soft clip (hard ceiling 0.95) -> fade (mute) -> destination
//                                                         └─> analyser (pre-fade, for tests)

import { createMusic } from "./audio-music";
import { createSfx } from "./audio-sfx";
import { createCustomPlayer, fadeParam } from "./audio-custom";
import { computeMix, speedNorm, ONESHOTS, REVEAL_P } from "./audio-mix";
import { makeNoiseBuffers, softClipCurve, gainNode, ease } from "./audio-util";

const MUSIC_TRIM = 0.8;
const SFX_TRIM = 0.9;
const MASTER_TRIM = 0.9;
const CUSTOM_LEVEL = 0.85; // music bus gain (x MUSIC_TRIM 0.8 = 0.68): the clip peaks at -1.8 dBFS; the sfx duck it by up to -5 dB under the roars
const SILENT_AT = 0.995; // the normal website starts: everything cinematic fades out
const SILENT_BACK = 0.99; // hysteresis

export function createCore(ctx) {
  const noise = makeNoiseBuffers(ctx);

  const master = gainNode(ctx, MASTER_TRIM);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 18;
  comp.ratio.value = 4;
  comp.attack.value = 0.02;
  comp.release.value = 0.35;
  const clip = ctx.createWaveShaper();
  clip.curve = softClipCurve();
  clip.oversample = "2x";
  const fade = gainNode(ctx, 0);
  const anaPre = ctx.createAnalyser();
  anaPre.fftSize = 2048;
  anaPre.smoothingTimeConstant = 0;
  const anaOut = ctx.createAnalyser();
  anaOut.fftSize = 512;
  anaOut.smoothingTimeConstant = 0.7;

  const cine = gainNode(ctx, 1); // fades to 0 once the pinned descent is over
  cine.connect(master);
  master.connect(comp).connect(clip).connect(fade).connect(ctx.destination);
  clip.connect(anaPre);
  fade.connect(anaOut);

  const musicTrim = gainNode(ctx, MUSIC_TRIM);
  const sfxTrim = gainNode(ctx, SFX_TRIM);
  musicTrim.connect(cine);
  sfxTrim.connect(cine);
  const sfx = createSfx(ctx, sfxTrim, noise);

  // generative score (built lazily: only when there is no custom clip, or for the static fallback hero)
  const genGain = gainNode(ctx, 1);
  genGain.connect(musicTrim);
  let music = null;
  // custom clip: player -> customBus (ducking under the sfx) -> musicTrim
  const customBus = gainNode(ctx, 0);
  customBus.connect(musicTrim);
  let player = null;

  // per-step state
  let lastP = null;
  let lastT = null;
  let speed = 0; // smoothed |dp/dt| (progress units per second)
  let silent = false;
  const above = ONESHOTS.map(() => false);
  const lastFire = ONESHOTS.map(() => -99);
  let lv = null;

  // music source: "pending" (silent until the engine knows whether a custom clip exists) | "custom" | "generative"
  let musicMode = "pending";
  const wantsGenerative = (mode) => mode === "failed" || musicMode === "generative";

  const api = {
    ctx,
    sfx,
    master,
    fade,
    anaPre,
    anaOut,
    get music() {
      return music;
    },
    get player() {
      return player;
    },
    get speed() {
      return speed;
    },
    get levels() {
      return lv;
    },
    get customActive() {
      return !!player;
    },

    /** smooth master fade (mute / unmute / tab hidden) */
    fadeTo(v, tau = 0.4) {
      ease(fade.gain, v, ctx.currentTime, tau);
    },
    setFadeImmediate(v) {
      fade.gain.cancelScheduledValues(0);
      fade.gain.setValueAtTime(v, 0);
    },

    /** no custom clip: the generative score is the music */
    useGenerativeMusic() {
      musicMode = "generative";
      return api.ensureGenerative();
    },
    ensureGenerative() {
      if (!music) music = createMusic(ctx, genGain, noise);
      return music;
    },

    /** use a decoded user clip as the music (the generative score stays silent unless the static fallback needs it) */
    setCustom(buffer, meta) {
      if (player) player.dispose();
      player = createCustomPlayer(ctx, buffer, meta, customBus);
      musicMode = "custom";
      ease(genGain.gain, 0, ctx.currentTime, 0.8);
    },

    /**
     * One tick of the mixer.
     * @param p     smoothed experience progress
     * @param t     audio-clock time (ctx.currentTime)
     * @param mode  "cine" (the pinned descent and everything after) | "failed" (static fallback hero: soft generative bed only)
     */
    step(p, t, mode = "cine") {
      const failed = mode === "failed";
      if (lastT !== null && t > lastT) {
        const raw = Math.abs(p - lastP) / (t - lastT);
        const k = 1 - Math.exp(-(t - lastT) / 0.35);
        speed += (Math.min(raw, 0.2) - speed) * k;
      }
      const dp = lastP === null ? 0 : p - lastP;
      const jumped = Math.abs(dp) > 0.06; // a seek / debug override, not continuous travel
      const now = t;

      // the website part is silent (hysteresis), the static hero keeps its soft bed
      const wasSilent = silent;
      if (!failed) {
        if (!silent && p >= SILENT_AT) silent = true;
        else if (silent && p < SILENT_BACK) silent = false;
      } else silent = false;
      if (lastP === null) {
        cine.gain.setValueAtTime(silent ? 0 : 1, now);
      } else if (silent !== wasSilent) {
        // cinematic sfx + score: exactly 4 s out when the website starts, 2.5 s back in when the visitor returns
        fadeParam(cine.gain, silent ? 0 : 1, silent ? 4 : 2.5, now);
      }

      lv = computeMix(p, speedNorm(speed), failed);
      sfx.update(lv.sfx, now);
      sfx.tick(now);

      const gen = wantsGenerative(mode);
      if (gen) {
        if (!music) api.ensureGenerative();
        ease(genGain.gain, 1, now, 0.8);
        music.update(lv.music, now);
        music.tick(now);
      }
      if (player) {
        if (!failed) player.update(p, now, speed);
        // sidechain-ish ducking: the clip sits up to ~5 dB under the loud engines
        ease(customBus.gain, failed ? 0 : CUSTOM_LEVEL * lv.music.duck, now, 0.45);
      }

      // threshold one-shots (hysteresis: re-arm 0.012 below the threshold; never during seeks or in the static hero)
      ONESHOTS.forEach((o, i) => {
        const isAbove = p >= o.at;
        if (lastP === null) {
          above[i] = isAbove;
          return;
        }
        if (!above[i] && isAbove) {
          above[i] = true;
          if (!jumped && !failed && !silent && now - lastFire[i] > 0.9 && o.up) {
            lastFire[i] = now;
            sfx.oneShot(o.up[0], now + 0.02, ...o.up.slice(1));
            if (gen && music) {
              if (o.music === "shimmer") music.shimmerHit(now + 0.05);
              if (o.music === "reveal") music.reveal(now + 0.02);
            }
          }
        } else if (above[i] && p < o.at - 0.012) {
          above[i] = false;
          if (!jumped && !failed && !silent && now - lastFire[i] > 0.9 && o.down) {
            lastFire[i] = now;
            sfx.oneShot(o.down[0], now + 0.02, ...o.down.slice(1));
            if (gen && music && o.music === "reveal") music.unreveal(now + 0.02);
          }
        }
      });
      lastP = p;
      lastT = t;
    },

    /** keep only the named layers audible (calibration / tests); no names -> everything */
    solo(names) {
      const all = allTrims();
      Object.entries(all).forEach(([k, node]) => {
        if (node._orig === undefined) node._orig = node.gain.value;
        node.gain.value = !names || names.includes(k) ? node._orig : 0;
      });
    },

    /** set static trims by layer name (calibration / tests) */
    setTrims(map) {
      const all = allTrims();
      Object.entries(map).forEach(([k, v]) => {
        if (all[k]) {
          all[k]._orig = v;
          all[k].gain.value = v;
        }
      });
    },

    /** level snapshot for the dev hook / tests */
    snapshot() {
      const g = (n) => (n && n.gain ? n.gain.value : NaN);
      const ml = music ? music.layers : null;
      return {
        p: lastP,
        silent,
        speedN: speedNorm(speed),
        fade: g(fade),
        cine: g(cine),
        musicBus: music ? g(music.bus) : null,
        music: ml
          ? {
              sub: g(ml.sub.level),
              pad: g(ml.pad.level),
              arp: g(ml.arp.level),
              perc: g(ml.perc.level),
              choir: g(ml.choir.level),
              shimmer: g(ml.shimmer.level),
              final: g(ml.final.level),
              finalHit: g(ml.final.hit),
            }
          : null,
        custom: player ? { bus: g(customBus), ...player.debug(ctx.currentTime) } : null,
        sfx: {
          rocketSub: g(sfx.layers.rSub.level),
          rocketRoar: g(sfx.layers.rRoar.level),
          crackle: g(sfx.layers.crackle.level),
          wind: g(sfx.layers.wind.level),
          reentry: g(sfx.layers.reentry.level),
          whistle: g(sfx.layers.whistle.level),
          contrail: g(sfx.layers.contrail.level),
          whoosh: g(sfx.layers.whoosh.level),
          afterburner: g(sfx.layers.ab.level),
          whine: g(sfx.layers.whine.level),
          fanTone: g(sfx.fan.tone),
          fanBroad: g(sfx.fan.broad),
          riser: g(sfx.layers.riser.level),
          airy: g(sfx.layers.airy.level),
        },
        revealP: REVEAL_P,
      };
    },
  };

  function allTrims() {
    const m = music ? Object.fromEntries(Object.entries(music.layers).map(([k, l]) => [k, l.trim])) : {};
    return { ...m, ...sfx.trims };
  }

  return api;
}

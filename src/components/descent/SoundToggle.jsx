"use client";

import { useEffect, useRef, useState } from "react";
import { audio } from "@/lib/descent/audio";
import { descentStore } from "@/lib/descent/store";

const BARS = 4;
const SHOW_UNTIL = 0.15; // end of the intro act (acts.js): the button lives only in the opening

/**
 * Sound control (bottom-right, just above the letterbox bar).
 *  - sound is OFF by default: it only starts when the visitor clicks this button (no auto-start on any other gesture)
 *  - the button is only shown at the very start (the intro act); it is hidden for the rest of the descent and the website
 *  - it mutes / unmutes with a fade; the equalizer bars follow what is actually playing
 *  - the engine itself lives in lib/descent/audio.js (procedural score + sfx driven by descentStore.progress)
 */
export default function SoundToggle() {
  const [snap, setSnap] = useState(() => audio.getState());
  const [shown, setShown] = useState(() => {
    const s = descentStore.get();
    return (s.ready || s.failed) && s.introUi && s.progress < SHOW_UNTIL;
  });
  const [failed, setFailed] = useState(() => descentStore.get().failed);
  const [everMuted, setEverMuted] = useState(() => audio.prefersMuted());
  const bars = useRef([]);
  const raf = useRef(0);

  useEffect(() => {
    audio.retain();
    const offState = audio.subscribe((s) => {
      setSnap(s);
      if (s.status === "muted") setEverMuted(true);
      if (s.status === "on") setEverMuted(false);
    });
    // the optional music clip is fetched quietly once the preloader is done (nothing is decoded or played before a gesture)
    let warmTimer = 0;
    let warmed = false;
    const offStore = descentStore.subscribe((s) => {
      setShown((s.ready || s.failed) && s.introUi && s.progress < SHOW_UNTIL);
      setFailed(!!s.failed);
      if (s.ready && !warmed) {
        warmed = true;
        warmTimer = window.setTimeout(() => audio.warm(), 2500);
      }
    });
    return () => {
      offState();
      offStore();
      window.clearTimeout(warmTimer);
      audio.release();
    };
  }, []);

  // equalizer bars: follow the real output while sound is on, rest flat otherwise (no React state per frame)
  const on = snap.status === "on";
  useEffect(() => {
    const els = bars.current;
    const band = [0, 0, 0, 0];
    const smoothed = [0.2, 0.2, 0.2, 0.2];
    const paint = () => {
      const live = on && !document.hidden && audio.getBands(band);
      for (let i = 0; i < BARS; i++) {
        const target = live ? Math.min(1, 0.18 + band[i] * 1.9) : 0.18;
        smoothed[i] += (target - smoothed[i]) * 0.18;
        if (els[i]) els[i].style.transform = `scaleY(${smoothed[i].toFixed(3)})`;
      }
      raf.current = requestAnimationFrame(paint);
    };
    raf.current = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(raf.current);
  }, [on]);

  // no sound control without sound: unsupported WebAudio, or the static fallback hero (no cinematic to score)
  if (!snap.supported || failed) return null;

  const loading = snap.status === "loading";
  const idle = snap.status === "idle" && !everMuted;
  const label = loading ? "Loading" : on ? "Sound on" : "Sound off";

  return (
    <>
      <button
        type="button"
        data-sound-toggle
        tabIndex={shown ? 0 : -1}
        aria-hidden={!shown}
        aria-pressed={on || loading}
        aria-label={on || loading ? "Mute sound" : "Enable sound"}
        onClick={() => audio.toggle()}
        className={`font-space fixed z-50 flex cursor-pointer items-center gap-3 rounded-full border border-white/25 bg-black/35 px-4 py-2.5 text-[10px] uppercase leading-none tracking-[0.32em] text-white/85 backdrop-blur-md transition-[opacity,color,border-color,background-color] duration-700 hover:border-white/50 hover:bg-black/50 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF5A00] ${
          shown ? "opacity-100" : "pointer-events-none opacity-0"
        } ${idle ? "nw-sound-hint" : ""}`}
        style={{
          bottom: "calc(5.5vh + 1.5rem)",
          right: "2.5rem",
          // fades in with the scroll-lock sentence (0.3 s delay, 1.4 s ease-out); leaves quickly
          transition: `opacity ${shown ? "1.4s" : "0.5s"} cubic-bezier(0.22, 1, 0.36, 1) ${shown ? "0.3s" : "0s"}, color 0.7s, border-color 0.7s, background-color 0.7s`,
        }}
      >
        <span className="flex h-3.5 items-end gap-0.5" aria-hidden="true">
          {Array.from({ length: BARS }, (_, i) => (
            <span
              key={i}
              ref={(el) => (bars.current[i] = el)}
              className={`block h-full w-0.5 origin-bottom rounded-full ${loading ? "nw-sound-load" : ""} bg-[#FF5A00]`}
              style={{ transform: "scaleY(0.18)", animationDelay: `${i * 0.12}s` }}
            />
          ))}
        </span>
        <span>{label}</span>
        {idle && <span className="nw-sound-cta text-[#FF5A00]">Enable</span>}
      </button>
      <style>{`
        .nw-sound-hint { animation: nwSoundRing 2.8s ease-in-out infinite; }
        .nw-sound-cta { animation: nwSoundCta 2.8s ease-in-out infinite; }
        .nw-sound-load { animation: nwSoundLoad 0.9s ease-in-out infinite alternate; }
        @keyframes nwSoundRing {
          0%, 100% { box-shadow: 0 0 0 0 rgba(255, 90, 0, 0); }
          50% { box-shadow: 0 0 0 7px rgba(255, 90, 0, 0.16); }
        }
        @keyframes nwSoundCta { 0%, 100% { opacity: 0.45; } 50% { opacity: 1; } }
        @keyframes nwSoundLoad { from { opacity: 0.35; } to { opacity: 1; } }
        @media (prefers-reduced-motion: reduce) {
          .nw-sound-hint, .nw-sound-cta, .nw-sound-load { animation: none; }
        }
      `}</style>
    </>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { descentStore } from "@/lib/descent/store";
import { ALTITUDE_KEYS, altitudeAt, clamp01 } from "@/lib/descent/acts";

const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const BAR_H = "5.5vh"; // cinematic letterbox height
const fmt = (km) => (km >= 100 ? Math.round(km).toString() : km.toFixed(1));

/**
 * Overlay for the pinned descent section (everything is driven by the
 * smoothed descentStore.progress through refs, no React renders per frame):
 *  - (the intro header is real 3D text inside the scene, see lib/descent/intro3d.js; a flat DOM header in
 *    Monument Extended is rendered only as a fallback when descentStore.intro3dFailed is set)
 *  - left-side altitude bar with a marker + live readout that travels down it
 *  - cinematic letterbox bars (they lift at the end of the finale)
 *  - the final NORTHWIND / AEROSPACE reveal
 */
export default function DescentHUD() {
  // fallback: the DOM header shows only if the 3D intro text could not be built
  const [fallback, setFallback] = useState(() => descentStore.get().intro3dFailed);
  const fallbackRef = useRef(fallback);
  const hudRef = useRef(null);
  const line1 = useRef(null);
  const line2 = useRef(null);
  const eyebrow = useRef(null);
  const markerRef = useRef(null);
  const readoutRef = useRef(null);
  const fillRef = useRef(null);
  const hintRef = useRef(null);
  const titleRef = useRef(null);
  const subtitleRef = useRef(null);
  const barTop = useRef(null);
  const barBottom = useRef(null);
  const promptRef = useRef(null);

  const state = useRef({ introIn: 0, barsIn: false, titleShown: false, promptOn: false });
  const titleTl = useRef(null);
  const promptApi = useRef({ hidePrompt: () => {} });

  useEffect(() => {
    fallbackRef.current = fallback;
    if (!fallback) return undefined;
    // the fallback header appears (once, like the old one) as soon as it is mounted after the intro has landed
    const els = [line1.current, line2.current, eyebrow.current].filter(Boolean);
    if (!els.length) return undefined;
    gsap.set(els, { autoAlpha: 0 });
    if (!state.current.introIn) return undefined;
    const tl = gsap.timeline();
    tl.fromTo(eyebrow.current, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 1.2, ease: "power3.out" }).fromTo(
      [line1.current, line2.current],
      { autoAlpha: 0, y: 40, filter: "blur(14px)", letterSpacing: "0.5em" },
      { autoAlpha: 1, y: 0, filter: "blur(0px)", letterSpacing: "0.12em", duration: 2, ease: "power4.out", stagger: 0.25 },
      "-=0.8"
    );
    return () => tl.kill();
  }, [fallback]);

  useEffect(() => {
    const off = descentStore.subscribe((s) => {
      if (s.intro3dFailed !== fallbackRef.current) setFallback(s.intro3dFailed);
    });
    return off;
  }, []);

  // time-based entrances (header fades in, letterbox closes in) once the
  // 3D scene is ready and the preloader has wiped away
  useEffect(() => {
    const ctx = gsap.context(() => {
      const hdr = [line1.current, line2.current, eyebrow.current].filter(Boolean);
      if (hdr.length) gsap.set(hdr, { autoAlpha: 0 });
      gsap.set(titleRef.current, { autoAlpha: 0 });
      gsap.set(subtitleRef.current, { autoAlpha: 0 });
      gsap.set(promptRef.current, { autoAlpha: 0, y: 14 });

      titleTl.current = gsap
        .timeline({ paused: true })
        .fromTo(
          titleRef.current,
          { autoAlpha: 0, scale: 1.08, y: 30, filter: "blur(18px)", letterSpacing: "0.5em" },
          { autoAlpha: 1, scale: 1, y: 0, filter: "blur(0px)", letterSpacing: "0.18em", duration: 2.4, ease: "power4.out" }
        )
        .fromTo(
          subtitleRef.current,
          { autoAlpha: 0, y: 16, letterSpacing: "0.9em" },
          { autoAlpha: 1, y: 0, letterSpacing: "0.45em", duration: 1.8, ease: "power3.out" },
          "-=1.5"
        );
    });

    // scroll-lock notice: appears once the intro header has landed, fades when the user turns the lock off or the descent starts moving
    let promptOn = false;
    const showPrompt = () => {
      const s = descentStore.get();
      if (promptOn || s.mode !== null || s.progress > 0.03 || !promptRef.current) return;
      promptOn = true;
      state.current.promptOn = true;
      gsap.to(promptRef.current, { autoAlpha: 1, y: 0, duration: 1.4, ease: "power3.out", delay: 0.3, overwrite: true });
    };
    const hidePrompt = () => {
      if (!promptOn) return;
      promptOn = false;
      state.current.promptOn = false;
      gsap.to(promptRef.current, { autoAlpha: 0, y: -10, duration: 0.7, ease: "power2.inOut", overwrite: true });
    };
    promptApi.current = { hidePrompt };

    let started = false;
    const begin = () => {
      if (started) return;
      started = true;
      gsap.delayedCall(1.5, () => {
        state.current.barsIn = true;
        const tl = gsap.timeline();
        if (fallbackRef.current && eyebrow.current && line1.current && line2.current) {
          // flat DOM header (only when the 3D text is unavailable)
          tl.fromTo(eyebrow.current, { autoAlpha: 0, y: 14 }, { autoAlpha: 1, y: 0, duration: 1.4, ease: "power3.out" }).fromTo(
            [line1.current, line2.current],
            { autoAlpha: 0, y: 40, filter: "blur(14px)", letterSpacing: "0.5em" },
            { autoAlpha: 1, y: 0, filter: "blur(0px)", letterSpacing: "0.12em", duration: 2.2, ease: "power4.out", stagger: 0.25 },
            "-=1.0"
          );
        } else {
          // the 3D title is already on screen (it is frame 0); give the letterbox a beat to close, then the prompt
          tl.to({}, { duration: 1.1 });
        }
        tl.add(() => {
          state.current.introIn = 1;
          showPrompt();
          const hintHidden = state.current.promptOn && window.innerHeight < 820;
          if (hintRef.current) hintRef.current.style.opacity = String(hintHidden ? 0 : 1 - smooth(0.0, 0.03, descentStore.get().progress));
        });
        // letterbox bars: after they have closed in, drive their height straight from progress (no CSS lag)
        gsap.delayedCall(1.7, () => {
          if (barTop.current) barTop.current.style.transition = "none";
          if (barBottom.current) barBottom.current.style.transition = "none";
        });
      });
    };
    if (descentStore.get().ready) begin();
    const off = descentStore.subscribe((s) => s.ready && begin());

    return () => {
      off();
      ctx.revert();
    };
  }, []);

  useEffect(() => {
    const onUpdate = (s) => {
      const p = s.progress;

      // ---- start prompt goes away on any choice, or as soon as we start moving ----
      if (s.mode !== null || p > 0.03) promptApi.current.hidePrompt();

      // ---- fallback DOM header (only when the 3D text failed): scales past the viewer, each line at its own rate ----
      const f = smooth(0.012, 0.14, p);
      if (state.current.introIn && fallbackRef.current) {
        const fade = 1 - smooth(0.09, 0.14, p);
        const blur = smooth(0.08, 0.14, p) * 14;
        if (line1.current) {
          gsap.set(line1.current, {
            scale: 1 + Math.pow(f, 2.2) * 22,
            opacity: fade,
            filter: `blur(${blur}px)`,
            y: -f * 40,
          });
        }
        if (line2.current) {
          gsap.set(line2.current, {
            scale: 1 + Math.pow(f, 2.2) * 11,
            opacity: fade,
            filter: `blur(${blur}px)`,
            y: f * 40,
          });
        }
        if (eyebrow.current) {
          gsap.set(eyebrow.current, { opacity: 1 - smooth(0.012, 0.05, p), y: -f * 120 });
        }
      }

      // ---- altitude bar: the marker + readout travel down as we descend ----
      if (markerRef.current) markerRef.current.style.top = `${p * 100}%`;
      if (fillRef.current) fillRef.current.style.transform = `scaleY(${p})`;
      if (readoutRef.current) readoutRef.current.textContent = fmt(altitudeAt(p));

      // ---- scroll hint ----
      // (on short viewports the hint would collide with the start prompt, so it waits for the prompt to go away)
      const hintHidden = state.current.promptOn && window.innerHeight < 820;
      if (hintRef.current) hintRef.current.style.opacity = String(state.current.introIn && !hintHidden ? 1 - smooth(0.0, 0.03, p) : 0);

      // ---- altitude HUD drops away right after the airliner engine reveal (plane is the last beat) ----
      if (hudRef.current) hudRef.current.style.opacity = String(1 - smooth(0.835, 0.875, p));

      // ---- letterbox: closes in at the start, lifts after the title lands ----
      const lift = Math.max(smooth(0.9, 0.955, p), s.exit || 0);
      const barH = state.current.barsIn ? `calc(${BAR_H} * ${1 - lift})` : "0px";
      if (barTop.current) barTop.current.style.height = barH;
      if (barBottom.current) barBottom.current.style.height = barH;

      // ---- NORTHWIND AEROSPACE ----
      const show = p > 0.915;
      if (show !== state.current.titleShown) {
        state.current.titleShown = show;
        if (show) titleTl.current?.play();
        else titleTl.current?.reverse();
      }
    };
    onUpdate(descentStore.get());
    return descentStore.subscribe(onUpdate);
  }, []);

  return (
    <div className="pointer-events-none absolute inset-0 z-20 text-white">
      {/* cinematic letterbox */}
      <div
        ref={barTop}
        className="absolute inset-x-0 top-0 h-0 bg-black"
        style={{ transition: "height 1.4s cubic-bezier(0.7, 0, 0.2, 1)" }}
      />
      <div
        ref={barBottom}
        className="absolute inset-x-0 bottom-0 h-0 bg-black"
        style={{ transition: "height 1.4s cubic-bezier(0.7, 0, 0.2, 1)" }}
      />

      {/* fallback intro header: only when the 3D text could not be built (descentStore.intro3dFailed) */}
      {fallback && (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <p ref={eyebrow} className="font-space mb-8 text-[11px] uppercase tracking-[0.6em] text-white/70 md:text-xs">
            A descent from orbit
          </p>
          <h1
            ref={line1}
            className="font-monument text-[clamp(1.6rem,4.6vw,4.4rem)] uppercase leading-[1.05] tracking-[0.12em] text-white will-change-transform"
          >
            Experience the
          </h1>
          <h1
            ref={line2}
            className="font-monument mt-2 text-[clamp(1.6rem,4.6vw,4.4rem)] uppercase leading-[1.05] tracking-[0.12em] text-white will-change-transform"
          >
            story of flight
          </h1>
        </div>
      )}

      <div className="absolute inset-x-0 top-[66%] flex flex-col items-center text-center">
        {/* scroll lock notice: the lock is ON by default; the underlined link turns it off */}
        <div ref={promptRef} className="pointer-events-auto flex flex-col items-center opacity-0">
          <p className="font-outfit max-w-[46ch] px-6 text-center text-[13px] leading-relaxed tracking-[0.04em] text-white/75 md:text-sm">
            Scroll lock has been turned on for a better experience. Turn it off here:{" "}
            <button
              type="button"
              onClick={() => descentStore.set({ mode: "free", guided: false })}
              className="cursor-pointer text-white underline decoration-white/50 underline-offset-[5px] transition-colors duration-300 hover:text-[#FF5A00] hover:decoration-[#FF5A00] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#FF5A00]"
            >
              scroll freely
            </button>
          </p>
        </div>
      </div>

      <div ref={hudRef} className="absolute inset-0">
        {/* altitude bar (left): marker + readout descend along it */}
        <div className="absolute left-0 top-1/2 h-[58vh] -translate-y-1/2">
          <div className="font-space absolute -top-9 left-12 whitespace-nowrap text-[10px] uppercase tracking-[0.45em] text-white/55">
            Altitude · km
          </div>

          <div className="absolute left-16 top-0 h-full w-px bg-white/20">
            <div ref={fillRef} className="absolute inset-0 origin-top bg-[#FF5A00]" />

            {ALTITUDE_KEYS.map(([kp, km]) => (
              <div key={kp} className="absolute right-0 -translate-y-1/2" style={{ top: `${kp * 100}%` }}>
                <span className="font-space absolute right-3 top-1/2 -translate-y-1/2 text-[9px] tracking-[0.2em] text-white/45">
                  {fmt(km)}
                </span>
                <span className="absolute right-0 top-0 h-px w-2 bg-white/50" />
              </div>
            ))}

            {/* travelling marker */}
            <div
              ref={markerRef}
              className="absolute left-0 top-0 flex -translate-y-1/2 items-center"
              style={{ willChange: "top" }}
            >
              <span className="-ml-[5px] h-[11px] w-[11px] rotate-45 bg-[#FF5A00] shadow-[0_0_18px_rgba(255,90,0,0.9)]" />
              <span className="ml-4 flex items-baseline gap-2 whitespace-nowrap">
                <span
                  ref={readoutRef}
                  className="font-monument text-2xl leading-none tracking-[0.04em] text-white [text-shadow:0_0_24px_rgba(0,0,0,0.55)]"
                >
                  420
                </span>
                <span className="font-monument text-[10px] tracking-[0.2em] text-white/60">KM</span>
              </span>
            </div>
          </div>
        </div>

        {/* scroll hint */}
        <div
          ref={hintRef}
          className="font-space absolute bottom-[calc(5.5vh+1.5rem)] left-1/2 flex -translate-x-1/2 flex-col items-center gap-3 text-[10px] uppercase tracking-[0.5em] text-white/70 opacity-0 transition-opacity duration-700"
        >
          Scroll to descend
          <span className="h-10 w-px animate-pulse bg-linear-to-b from-white/80 to-transparent" />
        </div>
      </div>

      {/* finale: NORTHWIND AEROSPACE arrives in the clouds */}
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <h1
          ref={titleRef}
          className="font-monument text-[10vw] uppercase leading-none tracking-[0.18em] text-white will-change-transform [text-shadow:0_4px_40px_rgba(24,53,80,0.35)] xl:text-9xl"
        >
          NORTHWIND
        </h1>
        <p
          ref={subtitleRef}
          className="font-outfit mt-6 text-base uppercase tracking-[0.45em] text-white/90 [text-shadow:0_2px_24px_rgba(24,53,80,0.4)] lg:text-lg"
        >
          Aerospace
        </p>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { DESCENT_SCROLL_VH, LEASH } from "@/lib/descent/acts";
import { descentStore } from "@/lib/descent/store";
import { lenisRef } from "@/lib/descent/lenisRef";

gsap.registerPlugin(ScrollTrigger);

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Pinned, scroll-driven WebGL descent.
 *
 *   <DescentExperience onProgress={(p) => ...} manual={false}>
 *     ...overlay UI (HUD) - rendered above the canvas inside the pinned section
 *   </DescentExperience>
 *
 * Data flow:
 *   ScrollTrigger  --raw fraction-->  descentStore.scroll
 *   director       --smoothed (and rate-limited in GUIDED mode)-->  descentStore.progress
 *   leash (GUIDED) keeps the Lenis scroll position within LEASH of the displayed progress
 *   exit           0..1 how far the page has scrolled past the end of the pin (used for the hand-off to the website)
 *
 * `manual` leaves scroll alone (lab and tests drive `descentStore.override` instead).
 * If WebGL is unavailable (or the director fails) it sets descentStore.failed = true so the page can show a static hero.
 */
export default function DescentExperience({ onProgress, children, manual = false, className = "" }) {
  const sectionRef = useRef(null);
  const stageRef = useRef(null);
  const onProgressRef = useRef(onProgress);
  const manualRef = useRef(manual);

  useEffect(() => {
    onProgressRef.current = onProgress;
    manualRef.current = manual;
  });

  useLayoutEffect(() => {
    const section = sectionRef.current;
    const stage = stageRef.current;
    if (!section || !stage) return undefined;

    let cancelled = false;
    let director = null;
    let st = null;
    let io = null;
    let ro = null;
    let tick = null;
    let inView = true;
    let lastFade = -1;
    let lastReady = false;
    let lastNow = performance.now();
    let lastReported = -1;

    const canvas = document.createElement("canvas");
    canvas.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;display:block;opacity:0;transition:opacity .7s ease;";
    canvas.setAttribute("aria-hidden", "true");
    stage.appendChild(canvas);

    descentStore.set({ ready: false, loadProgress: 0, exit: 0, ...(manualRef.current ? {} : { override: null }) });
    if (process.env.NODE_ENV !== "production") window.__descentStore = descentStore;

    const writeScroll = (p) => {
      if (Math.abs(descentStore.get().scroll - p) > 1e-7) descentStore.set({ scroll: p });
    };

    st = ScrollTrigger.create({
      trigger: section,
      start: "top top",
      end: `+=${DESCENT_SCROLL_VH * 100}%`,
      pin: true,
      pinSpacing: true,
      anticipatePin: 1,
      invalidateOnRefresh: true,
      // useGSAP in sibling sections creates its triggers in the layout-effect phase; we must exist (and refresh) before them
      refreshPriority: 10,
      onUpdate: (self) => {
        if (!manualRef.current) writeScroll(self.progress);
      },
    });
    if (!manualRef.current) writeScroll(st.progress);

    const onVisibility = () => {
      lastNow = performance.now();
    };
    document.addEventListener("visibilitychange", onVisibility);

    io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) inView = e.isIntersecting;
      },
      { rootMargin: "120px 0px" }
    );
    io.observe(section);

    /**
     * GUIDED scroll leash: the Lenis scroll position (current AND target) may never run more than LEASH
     * ahead of / behind the displayed progress, and the pin cannot be left until progress reaches 1.
     * Clamping with an immediate scrollTo makes a hard fling meet a soft wall that moves at the
     * rate-limited speed, so scrollbar and animation stay locked together.
     */
    const leash = (p) => {
      const lenis = lenisRef.current;
      if (!lenis || !st) return;
      const len = st.end - st.start;
      if (!(len > 50)) return;
      const hiP = p >= 0.9995 ? Infinity : Math.min(1, p + LEASH);
      const hi = hiP === Infinity ? Infinity : st.start + hiP * len;
      const lo = p - LEASH > 0 ? st.start + (p - LEASH) * len : -Infinity;
      const far = Math.max(lenis.targetScroll, lenis.animatedScroll);
      const near = Math.min(lenis.targetScroll, lenis.animatedScroll);
      if (far > hi + 0.5) lenis.scrollTo(hi, { immediate: true, force: true });
      else if (near < lo - 0.5) lenis.scrollTo(lo, { immediate: true, force: true });
    };

    const fail = () => {
      // WebGL missing or the scene could not start: the page shows a static hero instead of the pinned descent,
      // and the preloader must not wait for a scene that will never exist.
      descentStore.set({ failed: true, ready: true });
    };

    (async () => {
      // 1) download every heavy asset first (never rejects)
      try {
        const assets = await import("@/lib/descent/assets");
        await assets.prefetchAssets();
      } catch {
        /* the loaders fall back to normal network requests */
      }
      if (cancelled) return;
      // 2) the scene
      let mod;
      try {
        mod = await import("@/lib/descent/director");
      } catch {
        if (!cancelled) fail();
        return;
      }
      if (cancelled) return;
      try {
        director = mod.createDirector(canvas);
      } catch {
        director = null;
      }
      if (!director) {
        if (!cancelled) fail();
        return;
      }
      director.resize();

      ro = new ResizeObserver(() => director && director.resize());
      ro.observe(stage);

      tick = () => {
        if (!director) return;
        const now = performance.now();
        const dt = (now - lastNow) / 1000;
        lastNow = now;

        if (!manualRef.current && st) writeScroll(st.progress);
        const store = descentStore.get();
        const p = director.advance(dt);
        if (p !== lastReported) {
          lastReported = p;
          onProgressRef.current?.(p);
        }

        // how far the page has scrolled past the end of the pin: drives a lag-proof hand-off to the website
        let exit = 0;
        if (st && !manualRef.current) exit = Math.min(1, Math.max(0, (window.scrollY - st.end) / 500));
        if (Math.abs(store.exit - exit) > 1e-3) descentStore.set({ exit });

        if (store.guided && !manualRef.current && store.override == null) leash(p);

        // fade the whole stage out at the very end so the Vanta sky shows through (also as soon as we leave the pin)
        const fade = Math.min(1 - smooth(0.95, 1.0, p), 1 - smooth(0, 0.6, exit));
        if (fade !== lastFade) {
          lastFade = fade;
          stage.style.opacity = String(fade);
          stage.style.visibility = fade <= 0.001 ? "hidden" : "visible";
        }
        const isReady = director.ready;
        if (isReady !== lastReady) {
          lastReady = isReady;
          canvas.style.opacity = isReady ? "1" : "0";
        }

        // pause rendering: tab hidden, offscreen, or fully handed off
        if (document.hidden || !inView || fade <= 0.001) return;
        director.render(dt);
      };
      gsap.ticker.add(tick);
    })();

    return () => {
      cancelled = true;
      if (tick) gsap.ticker.remove(tick);
      document.removeEventListener("visibilitychange", onVisibility);
      ro?.disconnect();
      io?.disconnect();
      st?.kill();
      director?.dispose();
      director = null;
      canvas.remove();
      stage.style.opacity = "1";
      stage.style.visibility = "visible";
    };
  }, []);

  return (
    <section ref={sectionRef} className={`relative h-screen w-full overflow-hidden ${className}`} data-descent>
      <div ref={stageRef} className="absolute inset-0 bg-black" />
      <div className="pointer-events-none absolute inset-0 z-10">{children}</div>
    </section>
  );
}

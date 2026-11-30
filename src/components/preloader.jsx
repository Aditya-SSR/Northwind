"use client";

import { useRef, useEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import { descentStore } from "@/lib/descent/store";
import { prefetchAssets } from "@/lib/descent/assets";

gsap.registerPlugin(useGSAP, ScrollTrigger);

const MIN_SECONDS = 2.6; // never faster than this
const MAX_WAIT_SECONDS = 90; // safety: never trap the page (slow connections get a long leash)
const DL_WEIGHT = 0.72; // share of the bar that is the download; the rest is building the scene

const mb = (bytes) => (bytes / 1048576).toFixed(1);

/**
 * Loading screen. The bar is real: first the heavy assets download (shown as
 * "xx.x MB / yy.y MB"), then the scene builds and compiles. The status sits
 * bottom-centre, just above the loading line.
 */
export default function Preloader({ onComplete }) {
  const containerRef = useRef(null);
  const percentRef = useRef(null);
  const barRef = useRef(null);
  const labelRef = useRef(null);
  const sizeRef = useRef(null);

  useEffect(() => {
    window.history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
    prefetchAssets(); // kick the download off immediately (idempotent)
  }, []);

  useGSAP(() => {
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";

    const start = performance.now();
    let shown = 0; // displayed 0..100
    let leaving = false;
    let wipe = null;
    let lastLabel = "";

    const setLabel = (text) => {
      if (text !== lastLabel && labelRef.current) {
        lastLabel = text;
        labelRef.current.textContent = text;
      }
    };

    const finish = () => {
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
      window.scrollTo(0, 0);
      ScrollTrigger.refresh();
      onComplete?.();
    };

    const tick = () => {
      if (leaving) return;
      const elapsed = (performance.now() - start) / 1000;
      const st = descentStore.get();

      const haveTotal = st.dlTotal > 0;
      const dlFrac = st.dlDone ? 1 : haveTotal ? Math.min(1, st.dlLoaded / st.dlTotal) : 0;
      const buildFrac = st.ready ? 1 : Math.min(0.97, st.loadProgress || 0);

      // real progress, plus a slow creep so the bar never looks frozen
      const real = DL_WEIGHT * dlFrac + (1 - DL_WEIGHT) * (dlFrac >= 1 ? buildFrac : 0);
      const creep = Math.min(0.9, elapsed / 40) * (dlFrac >= 1 ? 1 : 0.5);
      const gate = st.ready || elapsed > MAX_WAIT_SECONDS ? 1 : Math.min(0.99, Math.max(real, Math.min(creep, real + 0.08)));
      const timeFrac = Math.min(1, elapsed / MIN_SECONDS);
      const target = Math.min(timeFrac, gate) * 100;

      shown += (target - shown) * 0.1;
      if (target - shown < 0.05) shown = target;

      if (percentRef.current) percentRef.current.textContent = `${Math.round(shown)}%`;
      if (barRef.current) barRef.current.style.transform = `scaleX(${shown / 100})`;

      // status line + download size
      if (!st.dlDone && haveTotal) {
        setLabel("Downloading the experience");
        if (sizeRef.current) sizeRef.current.textContent = `${mb(st.dlLoaded)} MB / ${mb(st.dlTotal)} MB`;
      } else if (!st.ready) {
        setLabel(st.loadProgress > 0.75 ? "Compiling shaders" : "Building the scene");
        if (sizeRef.current && haveTotal) sizeRef.current.textContent = `${mb(st.dlTotal)} MB downloaded`;
      } else {
        setLabel("Ready");
        if (sizeRef.current && haveTotal) sizeRef.current.textContent = `${mb(st.dlTotal)} MB downloaded`;
      }

      if (shown >= 99.9 && target >= 100) {
        leaving = true;
        if (percentRef.current) percentRef.current.textContent = "100%";
        if (barRef.current) barRef.current.style.transform = "scaleX(1)";
        wipe = gsap.to(containerRef.current, {
          yPercent: -100,
          duration: 1.2,
          delay: 0.4,
          ease: "power4.inOut",
          onComplete: finish,
        });
      }
    };

    gsap.ticker.add(tick);

    return () => {
      gsap.ticker.remove(tick);
      wipe?.kill();
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-99999 flex flex-col justify-end bg-[#111111] text-white"
    >
      {/* big percent, bottom-right */}
      <div className="absolute bottom-24 right-10 overflow-hidden">
        <h2 ref={percentRef} className="font-monument text-6xl tracking-wide md:text-9xl">
          0%
        </h2>
      </div>

      {/* status, bottom-centre, just above the loading line */}
      <div className="font-space mb-6 flex flex-col items-center gap-2 text-center uppercase">
        <span ref={labelRef} className="text-[11px] tracking-[0.5em] text-white/80">
          Starting up
        </span>
        <span ref={sizeRef} className="min-h-4 text-[10px] tracking-[0.3em] text-white/45" />
      </div>

      {/* loading line */}
      <div className="h-[3px] w-full bg-white/10">
        <div
          ref={barRef}
          className="h-full w-full origin-left bg-[#FF5A00] shadow-[0_0_18px_rgba(255,90,0,0.8)]"
          style={{ transform: "scaleX(0)" }}
        />
      </div>
    </div>
  );
}

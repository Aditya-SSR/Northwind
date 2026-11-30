"use client";

import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Preloader from "@/components/preloader";
import VantaClouds from "@/components/VantaClouds";
import FormFollows from "@/components/FormFollows";
import StackScroll from "@/components/cardscroll";
import FAQSection from "@/components/faq";
import PartnerMarquee from "@/components/partners";
import LuxuryFooter from "@/components/footer";
import DesktopGate from "@/components/descent/DesktopGate";
import DescentExperience from "@/components/descent/DescentExperience";
import DescentHUD from "@/components/descent/DescentHUD";
import SoundToggle from "@/components/descent/SoundToggle";
import { descentStore } from "@/lib/descent/store";

// Vanta (a second WebGL scene) is only mounted for the last stretch of the descent and everything after it.
// It needs a moment to build, so it starts well before the finale.
const VANTA_AT = 0.6;

/** Static hero shown instead of the pinned descent when WebGL is unavailable or the user prefers reduced motion. */
function StaticHero() {
  const title = useRef(null);
  const sub = useRef(null);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.fromTo(title.current, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 1.8, ease: "power3.out", delay: 0.3 });
      gsap.fromTo(sub.current, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 1.6, ease: "power3.out", delay: 0.9 });
    });
    return () => ctx.revert();
  }, []);

  return (
    <section className="relative flex h-screen w-full flex-col items-center justify-center px-6 text-center text-white">
      <h1
        ref={title}
        className="font-monument text-[10vw] uppercase leading-none tracking-[0.18em] [text-shadow:0_4px_40px_rgba(24,53,80,0.35)] xl:text-9xl"
        style={{ visibility: "hidden" }}
      >
        NORTHWIND
      </h1>
      <p
        ref={sub}
        className="font-outfit mt-6 text-base uppercase tracking-[0.45em] text-white/90 [text-shadow:0_2px_24px_rgba(24,53,80,0.4)] lg:text-lg"
        style={{ visibility: "hidden" }}
      >
        Aerospace
      </p>
    </section>
  );
}

export default function Home() {
  const [showClouds, setShowClouds] = useState(false);
  const [failed, setFailed] = useState(() => descentStore.get().failed);

  useEffect(() => {
    // reduced motion: no pinned cinematic, show the static hero (the preloader must still finish)
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      descentStore.set({ failed: true, ready: true });
    }
    const sync = (s) => {
      setFailed((f) => (f === s.failed ? f : s.failed));
      if (s.failed || s.progress > VANTA_AT) setShowClouds(true);
    };
    sync(descentStore.get());
    return descentStore.subscribe(sync);
  }, []);

  // the pinned descent was swapped for the static hero (or never mounted): re-measure every other trigger
  useEffect(() => {
    if (!failed) return undefined;
    const id = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(id);
  }, [failed]);

  return (
    <DesktopGate>
      <Preloader />

      {/* fixed sound control; the soundtrack itself is generated in the browser (lib/descent/audio*.js) */}
      <SoundToggle />

      {/* sky layer behind everything: a flat gradient in the Vanta palette that is there immediately,
          with the Vanta clouds fading in on top once they are built (so the hand-off never shows a void) */}
      <div
        className="fixed inset-0 z-0"
        style={{ background: "linear-gradient(180deg, #68b8d7 0%, #8fbfdc 45%, #adc1de 100%)" }}
      >
        {showClouds && (
          <div className="vanta-fade absolute inset-0">
            <VantaClouds />
          </div>
        )}
      </div>

      <div className="relative z-10 w-full overflow-hidden">
        {failed ? (
          <StaticHero />
        ) : (
          <DescentExperience>
            <DescentHUD />
          </DescentExperience>
        )}

        <FormFollows />
        <StackScroll />
        <FAQSection />
        <PartnerMarquee />
        <LuxuryFooter />
      </div>

      <style>{`
        .vanta-fade { animation: vantaFadeIn 1.4s ease-out both; }
        @keyframes vantaFadeIn { from { opacity: 0; } to { opacity: 1; } }
      `}</style>
    </DesktopGate>
  );
}

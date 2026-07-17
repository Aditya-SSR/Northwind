"use client";

import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const PARTNERS = [
  "NASA",
  "EMIRATES",
  "NATO",
  "US DEPT OF DEFENSE",
  "SPACEX",
  "LOCKHEED MARTIN",
  "BOEING",
  "BAE SYSTEMS",
];

export default function PartnerMarquee() {
  const containerRef = useRef(null);
  const trackRef = useRef(null);

  useGSAP(
    () => {
      const tl = gsap.timeline({ repeat: -1 });

      tl.to(trackRef.current, {
        xPercent: -50,
        ease: "none",
        duration: 25,
      });

      let resetTimer;

      ScrollTrigger.create({
        trigger: document.documentElement,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => {
          const velocity = Math.abs(self.getVelocity());
          const timeScale = gsap.utils.clamp(1, 8, 1 + velocity / 1500);

          gsap.to(tl, {
            timeScale,
            duration: 0.2,
            overwrite: true,
          });

          clearTimeout(resetTimer);
          resetTimer = setTimeout(() => {
            gsap.to(tl, {
              timeScale: 1,
              duration: 1.5,
              ease: "power2.out",
              overwrite: true,
            });
          }, 150);
        },
      });

      return () => clearTimeout(resetTimer);
    },
    { scope: containerRef }
  );

  return (
    <section
      ref={containerRef}
      className="relative z-10 flex w-full flex-col items-center justify-center overflow-hidden bg-transparent py-32 text-white"
    >
      <p className="mb-10 font-outfit text-sm uppercase tracking-[0.4em] text-white/50">
        Trusted by global authorities
      </p>

      <div className="relative flex w-full max-w-full overflow-hidden border-y border-white/10 bg-white/5 py-10 backdrop-blur-md">
        <div ref={trackRef} className="flex w-max flex-nowrap items-center">
          {[...PARTNERS, ...PARTNERS].map((partner, index) => (
            <div
              key={index}
              className="marquee-part flex shrink-0 items-center px-10 md:px-20"
            >
              <span className="font-monument text-4xl tracking-widest text-white/80 transition-colors duration-300 hover:text-[#FF5A00] md:text-6xl">
                {partner}
              </span>
              <span className="ml-10 text-3xl text-[#FF5A00] md:ml-20">
                +
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
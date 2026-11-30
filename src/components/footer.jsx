"use client";

import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import Line from "./Line";

gsap.registerPlugin(ScrollTrigger, useGSAP);

export default function LuxuryFooter() {
  const footerRef = useRef(null);
  const largeTextRef = useRef(null);

  useGSAP(
    () => {

      gsap.fromTo(
        largeTextRef.current,
        {
          opacity: 0.1,
          scale: 0.9,
          y: 50,
        },
        {
          scrollTrigger: {
            trigger: footerRef.current,
            start: "top bottom",
            end: "bottom bottom",
            scrub: 1,
          },
          opacity: 1,
          scale: 1,
          y: 0,
          ease: "power3.out",
        }
      );
    },
    { scope: footerRef }
  );

  return (
    <footer
      ref={footerRef}
      className="relative z-10 w-full overflow-hidden bg-transparent px-6 pt-24 text-white"
    >
      <div className="mx-auto w-full max-w-7xl">
        

        <div className="grid grid-cols-1 gap-12 border-t border-white/10 pt-16 md:grid-cols-3">
          
          <div className="flex flex-col gap-4">
            <Line>
              <p className="font-outfit text-xs uppercase tracking-widest text-[#FF5A00]">
                Navigation
              </p>
            </Line>
            <ul className="font-outfit flex flex-col gap-2 text-base text-white/70">
              <li>
                <Line><a href="#engines" className="transition-colors hover:text-white">Engines</a></Line>
              </li>
              <li>
                <Line><a href="#engines" className="transition-colors hover:text-white">Defense</a></Line>
              </li>
              <li>
                <Line><a href="#engines" className="transition-colors hover:text-white">Future Propulsion</a></Line>
              </li>
              <li>
                <Line><a href="#careers" className="transition-colors hover:text-white">Careers</a></Line>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-4">
            <Line>
              <p className="font-outfit text-xs uppercase tracking-widest text-[#FF5A00]">
                Enquiries
              </p>
            </Line>
            <ul className="font-outfit flex flex-col gap-2 text-base text-white/70">
              <li>
                <Line><span className="block text-xs text-white/40">Engine programs</span></Line>
                <Line><a href="mailto:ops@northwind.com" className="transition-colors hover:text-white">ops@northwind.com</a></Line>
              </li>
              <li>
                <Line><span className="block text-xs text-white/40">Global Careers</span></Line>
                <Line><a href="mailto:careers@northwind.com" className="transition-colors hover:text-white">careers@northwind.com</a></Line>
              </li>
            </ul>
          </div>

          <div className="flex flex-col gap-4">
            <Line>
              <p className="font-outfit text-xs uppercase tracking-widest text-[#FF5A00]">
                Locations
              </p>
            </Line>
            <div className="font-outfit flex flex-col gap-4 text-sm text-white/60">
              <div>
                <Line><p>HQ — Seattle, WA</p></Line>
                <Line><p>Propulsion Development Lab</p></Line>
              </div>
              <div>
                <Line><p>EU — Munich, Germany</p></Line>
                <Line><p>Advanced Metallurgy Testing Center</p></Line>
              </div>
            </div>
          </div>
        </div>

  
        <div className="mt-20 flex flex-col justify-between gap-4 border-t border-white/10 py-8 text-xs text-white/60 md:flex-row font-outfit">
          <p>© 2026 Northwind Aerospace. NX-X1 Aurora, NX-F120 Tempest and NX-900 are Northwind engines.</p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <a href="#privacy" className="transition-colors hover:text-white">Privacy</a>
            <a href="#terms" className="transition-colors hover:text-white">Terms of Use</a>
            <p>
              Designed and built by{" "}
              <a
                href="https://lynxx.in"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Designed and built by LYNX, lynxx.in (opens in a new tab)"
                className="font-space tracking-[0.18em] text-white/70 underline decoration-white/20 underline-offset-4 transition-colors duration-300 hover:text-[#FF5A00] hover:decoration-[#FF5A00] focus-visible:text-[#FF5A00] focus-visible:decoration-[#FF5A00] focus-visible:outline-none"
              >
                LYNX
              </a>
            </p>
          </div>
        </div>

        <div className="relative flex w-full justify-center overflow-hidden pb-4 text-center">
            <h1
            ref={largeTextRef}
            className="font-monument block w-full text-[min(calc((100vw-3rem)/9.4),8.6rem)] font-black uppercase leading-none tracking-normal text-white select-none will-change-transform"
          >
            NORTHWIND
          </h1>
        </div>
      </div>
    </footer>
  );
}
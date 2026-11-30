"use client";

import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(ScrollTrigger, SplitText);

export default function FormFollows() {
  const containerRef = useRef(null);
  const trackRef = useRef(null);
  const paraRef = useRef(null);

  const formAnimRef = useRef(null);
  const followsAnimRef = useRef(null);
  const functionAnimRef = useRef(null);

  useGSAP(() => {
    if (!paraRef.current) return;

    if (window.innerWidth <= 767) {
      ScrollTrigger.normalizeScroll(true);
    }

    const split = new SplitText(paraRef.current, {
      type: "words",
      wordsClass: "inline-block will-change-transform",
    });

    const formStatic = containerRef.current.querySelector(".target-form");
    const followsStatic = containerRef.current.querySelector(".target-follows");
    const functionStatic = containerRef.current.querySelector(".target-function");

    const formAnim = formAnimRef.current;
    const followsAnim = followsAnimRef.current;
    const functionAnim = functionAnimRef.current;

    gsap.set(
      [formStatic, followsStatic, functionStatic],
      { visibility: "hidden" }
    );

    gsap.set(
      [formAnim, followsAnim, functionAnim],
      { visibility: "visible" }
    );

    const matchLocation = (staticEl, animEl) => {
      if (!staticEl || !animEl) return;
      gsap.set(animEl, { x: 0, y: 0 });

      const sRect = staticEl.getBoundingClientRect();
      const aRect = animEl.getBoundingClientRect();

      gsap.set(animEl, {
        x: sRect.left - aRect.left,
        y: sRect.top - aRect.top,
      });
    };

    const setLocations = () => {
      matchLocation(formStatic, formAnim);
      matchLocation(followsStatic, followsAnim);
      matchLocation(functionStatic, functionAnim);
    };

    setLocations();

    let tl;
    const mm = gsap.matchMedia();

    mm.add(
      {
        isDesktop: "(min-width:768px)",
        isMobile: "(max-width:767px)",
      },
      (context) => {
        const { isDesktop } = context.conditions;

        tl = gsap.timeline({
          scrollTrigger: {
            trigger: trackRef.current,
            pin: true, // This locks the component in place
            start: "top top",
            end: "+=400%", // Replaces your old 500vh
            scrub: 1,
          },
        });

        tl.to(split.words, {
          opacity: 0,
          rotationZ: 30,
          rotationX: 40,
          yPercent: -300,
          xPercent: 100,
          stagger: 0.05,
        }).to(
          [formAnim, followsAnim, functionAnim],
          {
            x: 0,
            y: 0,
            fontSize: isDesktop
              ? "clamp(2rem,4.5vw,8rem)"
              : "clamp(0.8rem,4.5vw,1.25rem)",
            duration: 2,
            ease: "power2.inOut",
          }
        );
      }
    );

    // The animated words begin exactly on top of the paragraph words. That needs their start offsets and font size
    // to be measured for the CURRENT viewport, so after every ScrollTrigger refresh (window resize, display font
    // loaded, layout change) we rewind, drop the stale inline size/offsets, measure again, make the tween forget its
    // recorded start values (they are re-recorded from the fresh state) and put the progress back.
    const rebuild = () => {
      if (!tl) return;
      const prog = tl.progress();
      tl.progress(0, true);
      gsap.set([formAnim, followsAnim, functionAnim], { clearProps: "fontSize,x,y" });
      setLocations();
      tl.invalidate();
      tl.progress(prog, true);
    };
    ScrollTrigger.addEventListener("refresh", rebuild);

    // the display font may not be loaded when we first measure: refresh (and so re-measure) once it is
    let disposed = false;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (!disposed) ScrollTrigger.refresh();
      });
    }

    return () => {
      disposed = true;
      ScrollTrigger.removeEventListener("refresh", rebuild);
      split.revert();
      mm.revert();
    };
  }, { scope: containerRef });

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-clip bg-transparent text-white"
    >
      <div className="container mx-auto">
        {/* Removed sticky and height classes from here */}
        <div ref={trackRef} className="relative flex min-h-screen flex-col items-center justify-center">
          <div className="absolute left-6 top-6 h-5 w-5 border-l border-t border-gray-300 opacity-60"></div>
          <div className="absolute bottom-6 right-6 h-5 w-5 border-b border-r border-gray-300 opacity-60"></div>

          <div className="relative flex w-full max-w-344 items-center justify-center px-4 md:px-12">
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-1.5 whitespace-nowrap md:gap-6 lg:gap-10">
              <div
                ref={formAnimRef}
                className="invisible font-monument text-[clamp(1.25rem,2.5vw,2.5rem)] tracking-wide text-white"
              >
                ENGINEER
              </div>
              <div
                ref={followsAnimRef}
                className="invisible font-monument text-[clamp(1.25rem,2.5vw,2.5rem)] tracking-wide text-white"
              >
                THE
              </div>
              <div
                ref={functionAnimRef}
                className="invisible font-monument text-[clamp(1.25rem,2.5vw,2.5rem)] tracking-wide text-white"
              >
                FUTURE
              </div>
            </div>

            <p
              ref={paraRef}
              className="font-outfit text-center text-[clamp(1.25rem,2.5vw,2.5rem)] leading-relaxed tracking-wide text-white z-10"
            >
              Every breakthrough begins with the ambition to{" "}
              <span className="target-form inline-block font-monument tracking-wide text-[#FF5A00]">
                ENGINEER
              </span>
              . Every turbine, compressor, and propulsion system is built to
              define{" "}
              <span className="target-follows inline-block font-monument tracking-wide text-[#FF5A00]">
                THE
              </span>{" "}
              next generation of aviation. We pursue uncompromising precision
              to shape the{" "}
              <span className="target-function inline-block font-monument tracking-wide text-[#FF5A00]">
                FUTURE
              </span>
              .
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
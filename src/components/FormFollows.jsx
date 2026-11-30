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

    const statics = [formStatic, followsStatic, functionStatic];
    const anims = [formAnim, followsAnim, functionAnim];

    gsap.set(statics, { visibility: "hidden" });
    gsap.set(anims, { visibility: "visible" });

    let mm = null;
    let rebuildTimer = null;

    /**
     * The three animated words travel from their place inside the paragraph to a row in the middle
     * while they grow. Their END state is a flex row, whose layout moves as the words grow, so the old
     * "offset from the flex slot" maths let THE cross FUTURE mid-animation. Now we:
     *   1. measure the true END layout (final font size, in the flex row),
     *   2. take the words out of the flex flow, anchored at exactly those END positions,
     *   3. animate x/y (from the paragraph position) and font-size together with ONE ease, so the
     *      gap between neighbours stays >= the end gap the whole way (no overlap, any width).
     * Everything is (re)measured on mount, after the fonts load, and on resize.
     */
    const build = () => {
      mm = gsap.matchMedia();
      mm.add(
        {
          isDesktop: "(min-width:768px)",
          isMobile: "(max-width:767px)",
        },
        (context) => {
          const { isDesktop } = context.conditions;
          const endSize = isDesktop ? "clamp(2rem,4.5vw,8rem)" : "clamp(0.8rem,4.5vw,1.25rem)";

          // 1) measure the END layout
          gsap.set(anims, { x: 0, y: 0, fontSize: endSize });
          const container = anims[0].parentElement.getBoundingClientRect();
          const end = anims.map((el) => el.getBoundingClientRect());

          // 2) out of flow, anchored at the END positions, back at the START size
          anims.forEach((el, i) => {
            gsap.set(el, {
              position: "absolute",
              left: end[i].left - container.left,
              top: end[i].top - container.top,
            });
          });
          gsap.set(anims, { clearProps: "fontSize" });
          const startSizes = anims.map((el) => getComputedStyle(el).fontSize);

          // 3) START offsets: from where each word sits in the paragraph
          const starts = anims.map((el, i) => {
            const a = el.getBoundingClientRect();
            const s = statics[i].getBoundingClientRect();
            return { x: s.left - a.left, y: s.top - a.top };
          });

          const tl = gsap.timeline({
            scrollTrigger: {
              trigger: trackRef.current,
              pin: true, // This locks the component in place
              start: "top top",
              end: "+=400%", // Replaces your old 500vh
              scrub: 1,
              invalidateOnRefresh: false,
            },
          });

          tl.to(split.words, {
            opacity: 0,
            rotationZ: 30,
            rotationX: 40,
            yPercent: -300,
            xPercent: 100,
            stagger: 0.05,
          });

          // Phase A: every word travels sideways to its END column while still small and still on its own
          //          paragraph line (the lines are far enough apart that the words can pass each other cleanly).
          // Phase B: only then do they grow and close the vertical gap. Left edges are already anchored at the
          //          END positions, so a growing word can never reach its right-hand neighbour (the end gap
          //          is >= the layout gap) - no overlap at any width, font or viewport.
          anims.forEach((el, i) => {
            tl.fromTo(
              el,
              { x: starts[i].x },
              { x: 0, duration: 1.2, ease: "power2.inOut", immediateRender: true },
              i === 0 ? undefined : "<"
            );
          });
          anims.forEach((el, i) => {
            tl.fromTo(
              el,
              { y: starts[i].y, fontSize: startSizes[i] },
              { y: 0, fontSize: endSize, duration: 1.0, ease: "power2.inOut", immediateRender: true },
              i === 0 ? ">" : "<"
            );
          });
        }
      );
    };

    const rebuild = () => {
      mm?.revert();
      mm = null;
      gsap.set(anims, { clearProps: "position,left,top,fontSize,x,y,transform" });
      build();
      ScrollTrigger.refresh();
    };

    build();

    // fonts change the width of the words (Monument / Outfit): re-measure once they are really loaded
    let cancelled = false;
    if (document.fonts && document.fonts.status !== "loaded") {
      document.fonts.ready.then(() => {
        if (!cancelled) rebuild();
      });
    }

    let lastW = window.innerWidth;
    const handleResize = () => {
      if (window.innerWidth === lastW && window.innerHeight < 100) return;
      lastW = window.innerWidth;
      clearTimeout(rebuildTimer);
      rebuildTimer = setTimeout(() => {
        if (!cancelled) rebuild();
      }, 200);
    };

    window.addEventListener("resize", handleResize);

    return () => {
      cancelled = true;
      clearTimeout(rebuildTimer);
      window.removeEventListener("resize", handleResize);
      split.revert();
      mm?.revert();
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

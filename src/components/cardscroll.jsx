"use client";

import { useRef } from "react";
import Image from "next/image";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";


gsap.registerPlugin(ScrollTrigger, useGSAP);

const CARDS = [
  {
    id: 1,
    title: "NX-X1 Aurora",
    index: "01",
    lede: "A staged-combustion methalox engine for reusable launch vehicles.",
    body: "Aurora is built for deep throttling and repeated restarts, with a regeneratively cooled chamber designed for dozens of flights between overhauls.",
    specs: ["2,450 kN", "Methalox, staged combustion", "Launch"],
    img: "/cards/01-aurora.webp",
    alt: "A rocket engine nozzle firing in a test stand, with a blue exhaust glow",
  },
  {
    id: 2,
    title: "NX-F120 Tempest",
    index: "02",
    lede: "An afterburning turbofan for supersonic combat aircraft.",
    body: "Tempest holds Mach 2.2 with a compact core and a fast-spooling fan, and its modular hot section can be serviced at the flight line.",
    specs: ["195 kN class", "Mach 2.2", "Defense"],
    img: "/cards/02-tempest.webp",
    alt: "A jet engine on a test stand at night with a bright afterburner flame",
  },
  {
    id: 3,
    title: "NX-900",
    index: "03",
    lede: "A high-bypass turbofan for long-haul airliners.",
    body: "An 11:1 bypass ratio and a wide-chord fan cut fuel burn and noise on every sector. Fleet data shows time on wing well beyond the previous generation.",
    specs: ["340 kN class", "11:1 bypass", "Commercial"],
    img: "/cards/03-nx900.webp",
    alt: "Close view of a large turbofan engine fan with titanium blades",
  },
  {
    id: 4,
    title: "Global Support",
    index: "04",
    lede: "Maintenance and diagnostics for every engine we build.",
    body: "Engineers monitor engine health in flight and plan each shop visit before the aircraft lands. The aim is simple: more flying hours, fewer surprises.",
    specs: ["24/7 diagnostics", "On-wing repair", "Fleet availability"],
    img: "/cards/04-support.webp",
    alt: "A technician silhouetted on a maintenance stand beside a jet engine at sunset",
  },
  {
    id: 5,
    title: "Future Propulsion",
    index: "05",
    lede: "Hydrogen combustion, adaptive cycles and hybrid-electric drives.",
    body: "Test rigs are already running hydrogen combustors and variable-cycle cores. We are working on the airframe interfaces they will need.",
    specs: ["Hydrogen combustion", "Adaptive cycles", "Hybrid-electric"],
    img: "/cards/05-future.webp",
    alt: "A metal blended-wing aircraft model with two engines in a dark wind tunnel",
  },
];

const PEEK = 42;
const SCALE_STEP = 0.045;

export default function StackScroll() {
  const sectionRef = useRef(null);
  const cardRefs = useRef([]);

  const registerCard = (el) => {
    if (el && !cardRefs.current.includes(el)) cardRefs.current.push(el);
  };

  useGSAP(
    () => {
      const cards = cardRefs.current;
      if (!cards.length) return;

      const stackPose = (i) => ({
        y: i * PEEK,
        scale: 1 - i * SCALE_STEP,
      });

      cards.forEach((card, i) => {
        gsap.set(card, {
          zIndex: cards.length - i,
          y: window.innerHeight * 0.72 + i * PEEK,
          scale: stackPose(i).scale * 0.9,
          rotate: 0,
          transformOrigin: "50% 0%",
        });
      });

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: sectionRef.current,
          start: "top top",
          end: () => `+=${cards.length * window.innerHeight}`,
          pin: true,
          scrub: true,
          invalidateOnRefresh: true,
        },
      });

      cards.forEach((card, i) => {
        tl.to(
          card,
          { ...stackPose(i), ease: "power3.out", duration: 1.35 },
          i * 0.06
        );
      });

      tl.to({}, { duration: 0.35 });

      const flyAt = tl.duration();
      const flying = cards.slice(0, -1);

      flying.forEach((card, i) => {
        const time = flyAt + i;
        const behind = cards.slice(i + 1);

        tl.to(
          card,
          {
            y: () => -window.innerHeight * 1.15,
            rotate: -25,
            scale: 0.94,
            ease: "none",
            duration: 1,
          },
          time
        );

        tl.to(
          behind,
          {
            y: (idx) => stackPose(idx).y,
            scale: (idx) => stackPose(idx).scale,
            ease: "none",
            duration: 1,
          },
          time
        );
      });

      tl.to({}, { duration: 0.4 });
    },
    { scope: sectionRef }
  );

  return (
    <section
      id="engines"
      ref={sectionRef}
      className="relative flex min-h-screen flex-col items-center overflow-hidden bg-transparent px-5 pb-14 pt-10 text-white"
    >
      <div className="relative my-auto w-full max-w-275 flex-none">
        <div className="relative h-[62vh] max-h-135 w-full">
          {CARDS.map((card) => (
            <article
              key={card.id}
              ref={registerCard}
              className="absolute inset-0 grid grid-cols-1 gap-6 isolate overflow-hidden rounded-xl border border-white/35 bg-linear-to-br from-white/25 via-white/10 to-white/5 p-6 text-white shadow-[0_24px_70px_rgba(8,32,64,0.28),inset_0_1px_0_rgba(255,255,255,0.6),inset_0_0_44px_rgba(255,255,255,0.07)] backdrop-blur-2xl backdrop-saturate-150 [text-shadow:0_1px_2px_rgba(10,40,80,0.25),0_2px_22px_rgba(10,40,80,0.4)] before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-[linear-gradient(135deg,rgba(255,255,255,0.3)_0%,rgba(255,255,255,0)_40%,rgba(255,255,255,0.06)_100%)] before:content-[''] will-change-transform md:grid-cols-[1.15fr_0.85fr] md:gap-12 md:p-10"
            >
              <div className="order-2 flex min-w-0 flex-col justify-center md:order-1">
                <div className="mb-5 flex items-start justify-between gap-4">
                  <h3 className="font-outfit text-3xl font-semibold leading-none tracking-tight md:text-5xl">
                    {card.title}
                  </h3>
                  <span className="shrink-0 font-outfit text-2xl font-light tracking-wide opacity-40 md:text-4xl">
                    {card.index}
                  </span>
                </div>

                <p className="max-w-[30ch] font-outfit text-base font-medium leading-relaxed opacity-100 md:text-lg">
                  {card.lede}
                </p>

                <p className="mt-6 max-w-[40ch] font-outfit text-sm leading-7 opacity-95 md:mt-8 md:text-base">
                  {card.body}
                </p>

                <ul className="mt-6 flex flex-wrap items-center gap-y-2 border-t border-white/20 pt-4 font-space text-[0.68rem] uppercase tracking-[0.14em] text-white/90 md:mt-8">
                  {card.specs.map((spec, i) => (
                    <li key={spec} className="flex items-center">
                      {i === 0 ? (
                        <span aria-hidden className="mr-2.5 h-1.5 w-1.5 bg-[#FF5A00]" />
                      ) : (
                        <span aria-hidden className="mx-4 h-3 w-px bg-white/25" />
                      )}
                      {spec}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="relative order-1 flex h-[36%] min-h-32.5 items-stretch justify-end md:order-2 md:h-full md:min-h-0">
                <div className="relative h-full w-full overflow-hidden bg-[#111111] shadow-[0_10px_28px_rgba(0,0,0,0.14)] md:aspect-3/4 md:w-auto">
                  <Image
                    src={card.img}
                    alt={card.alt}
                    fill
                    sizes="(max-width: 768px) 100vw, 260px"
                    quality={80}
                    className="object-cover object-center transition-transform duration-700 hover:scale-105"
                  />
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
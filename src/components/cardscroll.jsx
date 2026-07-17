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
    title: "NX-900 Turbofan",
    index: "01",
    lede: "The flagship engine powering the world's next-generation airliners.",
    body: "Designed for long-haul commercial aviation, the NX-900 delivers exceptional fuel efficiency, lower emissions, and industry-leading reliability across millions of flight hours.",
    img: "/nx900.png",
  },
  {
    id: 2,
    title: "Defense Propulsion",
    index: "02",
    lede: "Mission-ready engines for the world's most demanding operations.",
    body: "Built for modern fighter aircraft, surveillance platforms, and strategic defense programs, our propulsion systems deliver rapid response, extreme durability, and uncompromising performance.",
    img: "/img2.jpg",
  },
  {
    id: 3,
    title: "Government Programs",
    index: "03",
    lede: "Engineering partnerships that shape national aerospace capabilities.",
    body: "Northwind collaborates with governments, research institutions, and aerospace agencies to develop propulsion technologies for future aviation and strategic missions.",
    img: "/img4.png",
  },
  {
    id: 4,
    title: "Global Support",
    index: "04",
    lede: "Keeping fleets mission-ready across every continent.",
    body: "Our worldwide maintenance, diagnostics, and engineering support network ensures maximum availability throughout every stage of an engine's operational life.",
    img: "/imh3.png",
  },
  {
    id: 5,
    title: "Future Propulsion",
    index: "05",
    lede: "Engineering the technologies that will define tomorrow's flight.",
    body: "From hydrogen combustion to adaptive engine architectures and hybrid-electric systems, we are building cleaner, smarter, and more capable propulsion for generations to come.",
    img: "/img5.jpg",
  },
];

const PEEK = 42;
const SCALE_STEP = 0.045;

export default function StackScroll() {
  const sectionRef = useRef(null);
  const cardRefs = useRef([]);
  cardRefs.current = [];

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
      ref={sectionRef}
      className="relative flex min-h-screen flex-col items-center overflow-hidden bg-transparent px-5 pb-14 pt-10 text-white"
    >
      <div className="relative my-auto w-full max-w-275 flex-none">
        <div className="relative h-[62vh] max-h-135 w-full">
          {CARDS.map((card) => (
            <article
              key={card.id}
              ref={registerCard}
              className="absolute inset-0 grid grid-cols-1 gap-6 rounded-sm border border-white/20 bg-white/10 p-6 text-white shadow-[0_18px_50px_rgba(0,0,0,0.28)] backdrop-blur-md will-change-transform md:grid-cols-[1.15fr_0.85fr] md:gap-12 md:p-10"
            >
              <div className="order-2 flex min-w-0 flex-col justify-center md:order-1">
                <div className="mb-5 flex items-start justify-between gap-4">
                  <h3 className="font-outfit text-3xl font-semibold leading-none tracking-tight md:text-5xl">
                    {card.title}
                  </h3>
                  <span className="shrink-0 font-outfit text-2xl font-light tracking-wide opacity-30 md:text-4xl">
                    {card.index}
                  </span>
                </div>

                <p className="max-w-[30ch] font-outfit text-base font-medium leading-relaxed opacity-80 md:text-lg">
                  {card.lede}
                </p>

                <p className="mt-8 max-w-[40ch] font-outfit text-sm leading-7 opacity-70 md:text-base">
                  {card.body}
                </p>
              </div>

              <div className="relative order-1 flex h-[36%] min-h-32.5 items-stretch justify-end md:order-2 md:h-full md:min-h-0">
                <div className="relative h-full w-full overflow-hidden bg-[#111111] shadow-[0_10px_28px_rgba(0,0,0,0.14)] md:aspect-3/4 md:w-65">
                  <Image
                    src={card.img}
                    alt={card.title}
                    fill
                    sizes="(max-width: 768px) 100vw, 33vw"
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
"use client";

import { useRef, useState } from "react";
import Preloader from "@/components/preloader";
import VantaClouds from "@/components/VantaClouds";
import FormFollows from "@/components/FormFollows";
import StackScroll from "@/components/cardscroll";
import FAQSection from "@/components/faq";
import PartnerMarquee from "@/components/partners";
import LuxuryFooter from "@/components/footer";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP);

export default function Home() {
  const hero = useRef(null);
  const subtitle = useRef(null);
  const planesGroup = useRef(null);
  

  const [isLoaded, setIsLoaded] = useState(false);

useGSAP(() => {

    gsap.set([hero.current, subtitle.current], { opacity: 0 });
    gsap.set(planesGroup.current, { x: "-80vw", y: "80vh", rotation: 45 });

    if (!isLoaded) return; 

    const tl = gsap.timeline();


    tl.to(
      planesGroup.current,
      { x: "80vw", y: "-80vh", duration: 3.5, ease: "power2.inOut" }
    );

    tl.fromTo(
      hero.current,
      { opacity: 0, scale: 0.9, y: 50 },
      { opacity: 1, scale: 1, y: 0, duration: 2.5, ease: "power4.out" },
      "<1.5"
    );

    tl.fromTo(
      subtitle.current,
      { opacity: 0, y: 20 },
      { opacity: 1, y: 0, duration: 1.5, ease: "power2.out" },
      "-=1.5"
    );
  }, { dependencies: [isLoaded] });

 return (
    <>

      <Preloader onComplete={() => setIsLoaded(true)} />

      <div className="fixed inset-0 z-0">
        <VantaClouds />
      </div>

      <div className="relative z-10 w-full overflow-hidden">
        <section className="relative flex min-h-screen items-center justify-center px-6">
          <div 
            ref={planesGroup} 
            className="pointer-events-none absolute z-30 flex items-center justify-center"
          >
            <svg className="absolute -bottom-16 -left-16 opacity-80" width="48" height="48" viewBox="0 0 24 24" fill="white" xmlns="http://www.w3.org/2000/svg">
              <path d="M21 16V14L13 9V3.5C13 2.67 12.33 2 11.5 2C10.67 2 10 2.67 10 3.5V9L2 14V16L10 13.5V19L8 20.5V22L11.5 21L15 22V20.5L13 19V13.5L21 16Z"/>
            </svg>

            <svg className="relative z-10" width="96" height="96" viewBox="0 0 24 24" fill="white" xmlns="http://www.w3.org/2000/svg">
              <path d="M21 16V14L13 9V3.5C13 2.67 12.33 2 11.5 2C10.67 2 10 2.67 10 3.5V9L2 14V16L10 13.5V19L8 20.5V22L11.5 21L15 22V20.5L13 19V13.5L21 16Z"/>
            </svg>

            <svg className="absolute -bottom-16 -right-16 opacity-80" width="48" height="48" viewBox="0 0 24 24" fill="white" xmlns="http://www.w3.org/2000/svg">
              <path d="M21 16V14L13 9V3.5C13 2.67 12.33 2 11.5 2C10.67 2 10 2.67 10 3.5V9L2 14V16L10 13.5V19L8 20.5V22L11.5 21L15 22V20.5L13 19V13.5L21 16Z"/>
            </svg>
          </div>

          <div className="relative z-20 text-center">
            <div className="overflow-hidden pb-4">
              <h1
                ref={hero}
                className="font-monument text-[10vw] sm:text-6xl md:text-7xl lg:text-8xl xl:text-9xl uppercase tracking-widest sm:tracking-[0.18em] text-white leading-none will-change-transform"
              >
                NORTHWIND
              </h1>
            </div>

            <p
              ref={subtitle}
              className="font-outfit mt-5 text-sm sm:text-base md:text-lg uppercase tracking-[0.45em] text-white/80 will-change-transform"
            >
              Aerospace
            </p>
          </div>
        </section>

        <FormFollows />
        <StackScroll />
        <FAQSection />
        <PartnerMarquee />
        <LuxuryFooter />
      </div>
    </>
  );
}
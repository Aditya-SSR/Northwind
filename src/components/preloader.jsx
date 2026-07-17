"use client";

import { useRef, useEffect } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

gsap.registerPlugin(useGSAP, ScrollTrigger);

export default function Preloader({ onComplete }) {
  const containerRef = useRef(null);
  const percentRef = useRef(null);

  useEffect(() => {

    if (window.innerWidth < 768) {
      alert("This experience is optimized for desktop. Mobile performance may be limited.");
    }
    
    window.history.scrollRestoration = "manual";
    window.scrollTo(0, 0);
  }, []);

  useGSAP(() => {
    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";

    const counter = { value: 0 };

    const tl = gsap.timeline({
      defaults: {
        ease: "power3.inOut",
      },
      onComplete: () => {
        document.documentElement.style.overflow = "";
        document.body.style.overflow = "";
        window.scrollTo(0, 0);
        ScrollTrigger.refresh();
        onComplete?.();
      },
    });

    tl.to(counter, {
      value: 100,
      duration: 2.5,
      onUpdate: () => {
        if (percentRef.current) {
          percentRef.current.textContent = `${Math.round(counter.value)}%`;
        }
      },
    });

    tl.to(containerRef.current, {
      yPercent: -100,
      duration: 1.2,
      ease: "power4.inOut",
    });

    return () => {
      tl.kill();
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-99999 flex items-end justify-end bg-[#111111] p-10 text-white"
    >
      <div className="overflow-hidden">
        <h2
          ref={percentRef}
          className="font-monument text-6xl tracking-wide md:text-9xl"
        >
          0%
        </h2>
      </div>
    </div>
  );
}
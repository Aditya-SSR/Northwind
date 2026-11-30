"use client";

import React, { useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";
import Line from "./Line";

gsap.registerPlugin(ScrollTrigger, useGSAP);

const FAQS = [
  {
    id: "01",
    question: "What does Northwind build?",
    answer:
      "Engines, for other manufacturers: the NX-X1 Aurora for launch vehicles, the NX-F120 Tempest for fighter aircraft and the NX-900 for airliners. We do not build airframes or fly our own aircraft.",
  },
  {
    id: "02",
    question: "Are Northwind engines certified?",
    answer:
      "Each engine is certified or qualified against the rules of the program it flies in: civil airworthiness authorities for the NX-900, defense qualification for Tempest, and launch provider and range requirements for Aurora.",
  },
  {
    id: "03",
    question: "How does Northwind support operators after delivery?",
    answer:
      "Our engineers monitor engine health in service, plan shop visits before they are due and repair on wing where they can. Spares ship from regional hubs, so aircraft spend less time on the ground.",
  },
  {
    id: "04",
    question: "Is Northwind working on cleaner propulsion?",
    answer:
      "Yes. Our test rigs run hydrogen combustors and variable-cycle cores today, and the NX-900 is cleared for sustainable aviation fuel blends. Hybrid-electric drives are at an earlier, study stage.",
  },
  {
    id: "05",
    question: "Does Northwind work with governments?",
    answer:
      "Yes, mostly as a supplier to defense and space programs that have their own prime contractor. Export-controlled work goes through licensed channels in each country.",
  },
];

export default function FAQSection() {
  const containerRef = useRef(null);
  const [openIndex, setOpenIndex] = useState(null);

  const toggleFaq = (index) => {
    setOpenIndex(openIndex === index ? null : index);
  };

  useGSAP(
    () => {
      gsap.from(".faq-item", {
        scrollTrigger: {
          trigger: containerRef.current,
          start: "top 80%",
        },
        y: 40,
        opacity: 0,
        duration: 1,
        stagger: 0.15,
        ease: "power3.out",
      });

      gsap.from(".faq-header", {
        scrollTrigger: {
          trigger: containerRef.current,
          start: "top 85%",
        },
        y: 30,
        opacity: 0,
        duration: 1,
        ease: "power3.out",
      });
    },
    { scope: containerRef }
  );

  return (
    <section
      ref={containerRef}
      className="relative z-10 w-full bg-transparent px-6 py-32 text-white"
    >
      <div className="mx-auto max-w-5xl">
        
        <div className="faq-header mb-12 flex flex-col justify-between border-b border-white/20 pb-8 md:flex-row md:items-end">
          <Line>
            <h2 className="font-monument text-5xl tracking-widest text-white md:text-7xl">
              FAQS
            </h2>
          </Line>
          <Line>
            <p className="font-outfit mt-4 max-w-60 text-sm text-white/60 md:mt-0 md:text-right">
              Questions we hear most from airframe partners and operators.
            </p>
          </Line>
        </div>

        <div className="flex flex-col">
          {FAQS.map((faq, index) => {
            const isOpen = openIndex === index;
            
            return (
              <div
                key={index}
                onClick={() => toggleFaq(index)}
                className="faq-item group cursor-pointer border-b border-white/20 transition-colors duration-300 hover:border-white/80"
              >
                <div className="flex items-center gap-6 py-8 md:gap-12">
                  <span 
                    className={`font-monument text-xl transition-colors duration-300 md:text-2xl md:group-hover:text-[#FF5A00] ${isOpen ? "text-[#FF5A00]" : "text-white/50"}`}
                  >
                    {faq.id}
                  </span>
                  
                  <Line>
                    <h3 className="font-outfit flex-1 text-xl tracking-wide md:text-3xl">
                      {faq.question}
                    </h3>
                  </Line>
                  
                  <span 
                    className={`font-monument text-3xl transition-transform duration-500 md:group-hover:rotate-45 md:group-hover:text-[#FF5A00] ${isOpen ? "rotate-45 text-[#FF5A00]" : "text-white"}`}
                  >
                    +
                  </span>
                </div>

                <div 
                  className={`grid transition-[grid-template-rows] duration-500 ease-out md:group-hover:grid-rows-[1fr] ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
                >
                  <div className="overflow-hidden">
                    <div className="pb-8 pl-14 md:pl-20">
                      <p className="font-outfit max-w-3xl text-base leading-relaxed text-white/70 md:text-lg">
                        {faq.answer}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        
        <div className="mt-2 h-0.5 w-full bg-white text-transparent">_</div>
      </div>
    </section>
  );
}
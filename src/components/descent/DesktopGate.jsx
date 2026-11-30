"use client";

import { useEffect, useState } from "react";

const QUERY = "(min-width: 1024px) and (pointer: fine)";

/**
 * Desktop-only gate. The descent is a heavy WebGL experience, so on phones /
 * tablets we render a polite notice and never mount (or load) any of it.
 */
export default function DesktopGate({ children }) {
  const [isDesktop, setIsDesktop] = useState(null); // null = not measured yet

  useEffect(() => {
    const mq = window.matchMedia(QUERY);
    const update = () => setIsDesktop(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  if (isDesktop === null) {
    return <div className="fixed inset-0 z-99999 bg-[#111111]" />;
  }

  if (!isDesktop) {
    return (
      <main className="fixed inset-0 z-99999 flex flex-col items-center justify-center bg-[#111111] px-8 text-center text-white">
        <svg
          className="mb-10 opacity-90"
          width="56"
          height="56"
          viewBox="0 0 24 24"
          fill="#FF5A00"
          aria-hidden="true"
        >
          <path d="M21 16V14L13 9V3.5C13 2.67 12.33 2 11.5 2C10.67 2 10 2.67 10 3.5V9L2 14V16L10 13.5V19L8 20.5V22L11.5 21L15 22V20.5L13 19V13.5L21 16Z" />
        </svg>
        <h1 className="font-monument text-2xl uppercase leading-snug tracking-[0.14em] sm:text-3xl">
          Built for<br />bigger skies
        </h1>
        <p className="font-outfit mt-6 max-w-[34ch] text-base leading-relaxed text-white/70">
          This is a heavy, cinematic 3D experience. Please open it on a desktop
          or a larger screen.
        </p>
        <span className="font-space mt-10 text-xs uppercase tracking-[0.4em] text-white/40">
          Desktop only
        </span>
      </main>
    );
  }

  return children;
}

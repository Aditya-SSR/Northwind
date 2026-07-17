"use client";

import { useEffect, useRef } from "react";
import gsap from "gsap";

export default function Cursor() {
  const cursorRef = useRef(null);

  useEffect(() => {
    const xTo = gsap.quickTo(cursorRef.current, "x", {
      duration: 0.45,
      ease: "power3.out",
    });

    const yTo = gsap.quickTo(cursorRef.current, "y", {
      duration: 0.45,
      ease: "power3.out",
    });

    const move = (e) => {
      xTo(e.clientX - 17);
      yTo(e.clientY - 17);
    };

    window.addEventListener("mousemove", move);

    return () => {
      window.removeEventListener("mousemove", move);
    };
  }, []);

  return (
    <div
      ref={cursorRef}

      className="hidden md:block fixed top-0 left-0 z-9999 pointer-events-none"
    >
      <svg
        width="36"
        height="36"
        viewBox="0 0 24 24"
        fill="none"
        style={{ transform: "rotate(-45deg)" }}
      >
        <path
          d="M12 2.5c.4 0 .75.3.8.7l.5 5.2 6.4 4.1c.2.13.3.36.3.6v1.3c0 .3-.25.5-.55.45l-6.15-1.3v4.3l2 1.5c.15.1.2.28.2.45v1c0 .3-.28.52-.57.44L12 20.3l-2.93 1c-.3.08-.57-.14-.57-.44v-1c0-.17.05-.35.2-.45l2-1.5v-4.3l-6.15 1.3c-.3.05-.55-.15-.55-.45v-1.3c0-.24.1-.47.3-.6l6.4-4.1.5-5.2c.05-.4.4-.7.8-.7z"
          fill="white"
          stroke="rgba(0,0,0,0.25)"
          strokeWidth="0.5"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
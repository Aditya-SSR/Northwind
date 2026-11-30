"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import CLOUDS from "vanta/dist/vanta.clouds.min";

export default function VantaClouds() {
  const vantaRef = useRef(null);
  const effect = useRef(null);

  useEffect(() => {
    if (!effect.current) {
      try {
        effect.current = CLOUDS({
          el: vantaRef.current,
          THREE,

          mouseControls: true,
          touchControls: true,
          gyroControls: false,

          backgroundColor: 0xffffff,
          skyColor: 0x68b8d7,
          cloudColor: 0xadc1de,
          cloudShadowColor: 0x183550,
          sunColor: 0xff9919,
          sunGlareColor: 0xff6633,
          sunlightColor: 0xff9933,
          speed: 1,
        });
      } catch {
        // No WebGL: Vanta cannot start. Never let that take the page down; the CSS sky gradient behind it stays.
        effect.current = null;
      }
    }

    return () => {
      effect.current?.destroy();
      effect.current = null; // allow re-creation (React strict mode double-mounts)
    };
  }, []);

  return (
    <div
      ref={vantaRef}
      className="absolute inset-0 -z-10"
    />
  );
}
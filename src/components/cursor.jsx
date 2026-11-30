"use client";

import { useEffect } from "react";
import { descentStore } from "@/lib/descent/store";

/**
 * The site cursor is a native CSS cursor image (see globals.css), so there is
 * no DOM element to follow the mouse. This component only decides WHEN the
 * cursor is hidden: for the whole cinematic descent (the 3D shot is cleaner
 * without one) and visible again when the website starts.
 *
 * Visible: while the start prompt is on screen (before the user chooses
 * guided / free), after the descent, if the 3D scene failed, and as a safety
 * net if the scene never becomes ready.
 */
export default function Cursor() {
  useEffect(() => {
    const root = document.documentElement;
    const apply = (st) => {
      const show =
        st.progress >= 0.995 || st.failed || (st.mode === null && st.progress < 0.03);
      root.classList.toggle("nw-cursor-off", !show);
    };
    apply(descentStore.get());
    const off = descentStore.subscribe(apply);
    const fallback = setTimeout(() => {
      if (!descentStore.get().ready) root.classList.remove("nw-cursor-off");
    }, 28000);

    return () => {
      off();
      clearTimeout(fallback);
      root.classList.remove("nw-cursor-off");
    };
  }, []);

  return null;
}

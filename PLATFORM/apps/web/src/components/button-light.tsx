"use client";

import { useEffect } from "react";

/** Düğmelerin üstündeki ışık fareyi izler: imlecin yeri --lx / --ly olarak yazılır, parlama CSS'te çizilir (metre.css, "Düğmeler"). */
export function ButtonLight() {
  useEffect(() => {
    if (!window.matchMedia("(hover: hover)").matches) return;
    let el: HTMLElement | null = null;
    const move = (e: PointerEvent) => {
      const b = (e.target as Element | null)?.closest?.<HTMLElement>(".btn, .chip, .dd-btn, .dd-filter, .dock-tile") ?? null;
      if (el && el !== b) {
        el.style.removeProperty("--lx");
        el.style.removeProperty("--ly");
      }
      el = b;
      if (!b) return;
      const r = b.getBoundingClientRect();
      b.style.setProperty("--lx", `${e.clientX - r.left}px`);
      b.style.setProperty("--ly", `${e.clientY - r.top}px`);
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, []);
  return null;
}

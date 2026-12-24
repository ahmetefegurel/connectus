"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * Açılır menü kabuğu: açan düğmenin köşesinden büyür, aynı noktaya küçülerek kapanır.
 * CSS geçişi o anki değerden devam ettiği için açılırken kapatmak (ya da tersi) sıçratmaz.
 */
export function Popover({ open, className, role, children }: { open: boolean; className: string; role?: string; children: ReactNode }) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  const ref = useRef<HTMLDivElement>(null);
  const content = useRef(children);
  if (open) content.current = children;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open) {
      void el.offsetWidth; // başlangıç hali işlensin, geçiş oradan başlasın
      el.dataset.state = "open";
      return;
    }
    el.dataset.state = "closed";
    const t = setTimeout(() => setMounted(false), 200);
    return () => clearTimeout(t);
  }, [open, mounted]);

  if (!mounted) return null;
  return (
    <div ref={ref} className={`${className} pop`} role={role} data-state="closed" inert={!open}>
      {content.current}
    </div>
  );
}

"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Tek seçimli sekme sırası: seçim göstergesi seçenekler arasında kayar (yeniden çizilip belirmez). */
export function Segmented<T extends string>({ value, onChange, options, label, className, kind = "radio" }: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: ReactNode }[];
  label: string;
  className: string;
  kind?: "radio" | "tab";
}) {
  const box = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const b = box.current;
    const t = thumb.current;
    if (!b || !t) return;
    const place = () => {
      const on = b.querySelector<HTMLElement>("button.active");
      if (!on) return;
      t.style.width = `${on.offsetWidth}px`;
      t.style.height = `${on.offsetHeight}px`;
      t.style.transform = `translate(${on.offsetLeft}px, ${on.offsetTop}px)`;
    };
    place();
    // İlk yerleşim hareketsiz; sonraki seçimler kayar
    const raf = requestAnimationFrame(() => (t.dataset.ready = "1"));
    const ro = new ResizeObserver(place);
    ro.observe(b);
    for (const x of b.querySelectorAll("button")) ro.observe(x);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [value]);

  // Ok tuşlarıyla gezinme (radyo grubu ve sekme davranışı)
  const step = (dir: number) => {
    const i = options.findIndex((o) => o.value === value);
    const next = options[(i + dir + options.length) % options.length]!;
    onChange(next.value);
    box.current?.querySelectorAll<HTMLElement>("button")[options.indexOf(next)]?.focus();
  };

  return (
    <div
      ref={box}
      className={`segmented ${className}`}
      role={kind === "tab" ? "tablist" : "radiogroup"}
      aria-label={label}
      onKeyDown={(e) => {
        const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        step(dir);
      }}
    >
      <span ref={thumb} className="segmented-thumb" aria-hidden />
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role={kind}
            aria-selected={kind === "tab" ? on : undefined}
            aria-checked={kind === "radio" ? on : undefined}
            tabIndex={on ? 0 : -1}
            className={on ? "active" : ""}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

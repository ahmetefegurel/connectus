"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { project, rubberband, Spring } from "@/lib/spring";

type Mode = "right" | "bottom" | "center";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const NARROW = "(max-width: 720px)";

/**
 * Ekranın üstüne gelen yüzey. Geldiği yoldan geri gider; telefonda alttan çıkar ve parmakla aşağı çekilip kapatılır.
 * Hareket her an tutulup geri çevrilebilir, kapanırken arkadaki sayfa kilitlenmez.
 * body'ye taşınır: bulanık zeminli bir kapsayıcının (üst menü) içinde position: fixed o kutuya hapsolur.
 */
export function Sheet({ open, onClose, label, side = "center", className = "", children }: {
  open: boolean;
  onClose: () => void;
  label: string;
  /** Geniş ekrandaki yeri. Dar ekranda hep alttan gelir. */
  side?: "right" | "center";
  className?: string;
  children: ReactNode;
}) {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);

  const root = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const mode = useRef<Mode>(side);
  const spring = useRef<Spring | null>(null);
  const flick = useRef<number | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // Kapanırken içerik değişip titremesin: son açık hali çizilir
  const content = useRef(children);
  if (open) content.current = children;

  // 1 = tamamen dışarıda, 0 = yerinde
  const paint = useCallback((t: number) => {
    const p = panel.current;
    const r = root.current;
    if (!p || !r) return;
    const shown = Math.max(0, Math.min(1, 1 - t));
    r.style.setProperty("--shown", String(shown));
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calm || mode.current === "center") {
      p.style.opacity = String(shown);
      p.style.transform = calm ? "none" : `scale(${0.95 + 0.05 * shown})`;
    } else {
      p.style.opacity = "1";
      p.style.transform = mode.current === "right" ? `translate3d(${t * 100}%, 0, 0)` : `translate3d(0, ${t * 100}%, 0)`;
    }
  }, []);

  useLayoutEffect(() => {
    if (!mounted) return;
    const mq = window.matchMedia(NARROW);
    const pick = () => {
      mode.current = mq.matches ? "bottom" : side;
      if (root.current) root.current.dataset.mode = mode.current;
      paint(spring.current?.value ?? 1);
    };
    spring.current ??= new Spring(1, paint);
    pick();
    mq.addEventListener("change", pick);
    return () => mq.removeEventListener("change", pick);
  }, [mounted, side, paint]);

  useEffect(() => {
    const s = spring.current;
    if (!mounted || !s) return;
    const velocity = flick.current ?? undefined;
    flick.current = null;
    if (open) s.to(0, { response: 0.35 });
    else s.to(1, { response: 0.3, velocity, onRest: () => setMounted(false) });
  }, [open, mounted]);

  useEffect(
    () => () => {
      spring.current?.stop();
      spring.current = null;
    },
    [],
  );

  // Odak panele girer, içinde döner, kapanınca açan düğmeye geri gider
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return closeRef.current();
      if (e.key !== "Tab" || !panel.current) return;
      const all = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      const first = all[0];
      const last = all[all.length - 1];
      if (!first || !last) return e.preventDefault();
      const now = document.activeElement;
      if (e.shiftKey && (now === first || now === panel.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && now === last) {
        e.preventDefault();
        first.focus();
      }
    };
    const html = document.documentElement;
    const gap = window.innerWidth - html.clientWidth;
    html.style.overflow = "hidden";
    if (gap > 0) document.body.style.paddingRight = `${gap}px`;
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      html.style.overflow = "";
      document.body.style.paddingRight = "";
      before?.focus?.({ preventScroll: true });
    };
  }, [open]);

  /* Sürükleyerek kapatma: tutulan noktadan 1:1 izler; bırakınca hızın götüreceği yere göre karar verir */
  const drag = useRef<{ id: number; start: number; base: number; live: boolean; trail: { at: number; time: number }[] } | null>(null);

  const down = (e: RPointerEvent<HTMLDivElement>) => {
    const s = spring.current;
    const target = e.target as HTMLElement;
    if (!s || !open || drag.current || mode.current === "center" || target.closest("button, a, input, select, textarea")) return;
    const grip = target.closest("[data-sheet-grip]");
    // Fareyle başlıktaki yazı seçilebilsin; fare yalnızca tutamaktan sürükler
    if (!grip || (e.pointerType === "mouse" && !target.closest(".sheet-handle"))) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const at = mode.current === "right" ? e.clientX : e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
    s.set(s.value);
    drag.current = { id: e.pointerId, start: at, base: s.value, live: false, trail: [{ at, time: e.timeStamp }] };
  };

  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const p = panel.current;
    if (!d || !p || e.pointerId !== d.id) return;
    const at = mode.current === "right" ? e.clientX : e.clientY;
    if (!d.live) {
      if (Math.abs(at - d.start) < 8) return;
      d.live = true;
      d.start = at;
    }
    d.trail.push({ at, time: e.timeStamp });
    while (d.trail.length > 2 && e.timeStamp - d.trail[0]!.time > 90) d.trail.shift();
    const size = mode.current === "right" ? p.offsetWidth : p.offsetHeight;
    const px = d.base * size + at - d.start;
    spring.current?.set((px < 0 ? rubberband(px, size) : px) / size);
  };

  const up = (e: RPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const p = panel.current;
    const s = spring.current;
    if (!d || !p || !s || e.pointerId !== d.id) return;
    drag.current = null;
    const size = mode.current === "right" ? p.offsetWidth : p.offsetHeight;
    const a = d.trail[0]!;
    const b = d.trail[d.trail.length - 1]!;
    // Bırakmadan önce duraksadıysa hız yoktur
    const ms = b.time - a.time;
    const v = d.live && ms > 0 && e.timeStamp - b.time < 60 ? (b.at - a.at) / (ms / 1000) : 0;
    if (e.type !== "pointercancel" && d.live && s.value + project(v, 0.995) / size > 0.5) {
      flick.current = v / size;
      closeRef.current();
    } else s.to(0, { damping: v ? 0.8 : 1, response: 0.3, velocity: v / size });
  };

  if (!mounted) return null;
  return createPortal(
    <div ref={root} className="sheet" data-open={open || undefined} data-mode={side}>
      <div className="sheet-scrim" onClick={() => closeRef.current()} />
      <div
        ref={panel}
        className={`sheet-panel ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-hidden={!open}
        tabIndex={-1}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <div className="sheet-handle" data-sheet-grip aria-hidden />
        {content.current}
      </div>
    </div>,
    document.body,
  );
}

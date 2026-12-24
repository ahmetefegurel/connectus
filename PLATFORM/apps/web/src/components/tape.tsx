"use client";

import { formatTL } from "@tedarikhub/shared";
import { useRef, type CSSProperties, type PointerEvent as RPointerEvent } from "react";

export interface Tier {
  minPacks: number;
  unitPrice: number;
}

/** Cetvelin sonu: son kademenin biraz ötesi, yuvarlak bir sayı */
export function tapeMax(tiers: Tier[]) {
  const last = Math.max(...tiers.map((t) => t.minPacks));
  const raw = last * 1.22;
  const step = raw <= 12 ? 1 : raw <= 40 ? 2 : raw <= 90 ? 5 : raw <= 200 ? 10 : 50;
  return Math.max(4, Math.ceil(raw / step) * step);
}

/**
 * Şerit metre: çekildikçe koli artar, kademe fiyatı düşer. Kademeler ve fiyatlar gerçek ürün verisidir.
 * onChange verilirse ucu tutup çekilebilir (fare, dokunma, ok tuşları); verilmezse seçili miktarı gösterir.
 */
export function Tape({ tiers, value, onChange, pack, label }: { tiers: Tier[]; value: number; onChange?: (packs: number) => void; pack: string; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const sorted = [...tiers].sort((a, b) => a.minPacks - b.minPacks);
  const max = tapeMax(sorted);
  const min = sorted[0]!.minPacks;
  const minor = max <= 15 ? 0.25 : max <= 32 ? 0.5 : max <= 70 ? 1 : max <= 140 ? 2 : 5;
  const major = max <= 15 ? 1 : max <= 32 ? 5 : max <= 70 ? 10 : max <= 140 ? 20 : 50;
  const shown = Math.min(max, Math.max(0, value));
  const numbers = Array.from({ length: Math.floor(max / major) }, (_, i) => (i + 1) * major).filter((n) => n < max);

  const at = (e: RPointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    onChange?.(Math.max(min, Math.min(max, Math.round(((e.clientX - r.left) / r.width) * max))));
  };
  const style = { "--p": `${(shown / max) * 100}%`, "--minor": minor / max, "--major": major / max } as CSSProperties;

  return (
    <div className={`tape${onChange ? " tape-live" : ""}`} style={style}>
      <div className="tape-flags" aria-hidden>
        {sorted.map((t) => (
          <span key={t.minPacks} className={`tape-flag${value >= t.minPacks ? " on" : ""}`} style={{ left: `${(t.minPacks / max) * 100}%` }}>
            <b className="num">{formatTL(t.unitPrice)}</b>
            <small className="num">{t.minPacks} {pack}</small>
          </span>
        ))}
      </div>
      <div
        ref={box}
        className="tape-track"
        onPointerDown={
          onChange &&
          ((e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            e.currentTarget.dataset.drag = "1";
            at(e);
          })
        }
        onPointerMove={onChange && ((e) => e.currentTarget.dataset.drag && at(e))}
        onPointerUp={onChange && ((e) => delete e.currentTarget.dataset.drag)}
        onPointerCancel={onChange && ((e) => delete e.currentTarget.dataset.drag)}
      >
        <div className="tape-blade" aria-hidden>
          {numbers.map((n) => (
            <span key={n} className="num" style={{ left: `${(n / max) * 100}%` }}>
              {n}
            </span>
          ))}
        </div>
        {onChange ? (
          <div
            className="tape-hook"
            role="slider"
            tabIndex={0}
            aria-label={label}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={value}
            aria-valuetext={`${value} ${pack}`}
            onKeyDown={(e) => {
              const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: major, PageDown: -major }[e.key];
              const to = e.key === "Home" ? min : e.key === "End" ? max : d ? value + d : null;
              if (to === null) return;
              e.preventDefault();
              onChange(Math.max(min, Math.min(max, to)));
            }}
          />
        ) : (
          <div className="tape-hook" aria-hidden />
        )}
      </div>
    </div>
  );
}

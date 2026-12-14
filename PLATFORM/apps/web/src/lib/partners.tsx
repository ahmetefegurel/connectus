"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

/**
 * Hangi ödeme kuruluşu, finansman ortağı ve bildirim kanalının kullanıldığı (API: GET /entegrasyonlar).
 * Turkcell profilinde Paycell / Financell / BiP; genel profilde ad verilmez, metinler "ödeme kuruluşu" gibi kalır.
 * Logo kullanılmaz, yalnızca ad yazılır.
 */
interface Part {
  name: string;
  label: string;
  simulated: boolean;
}
export interface Partners {
  payment: Part;
  financing: Part;
  notifier: Part;
}

let cache: Partners | null = null;
let pending: Promise<Partners | null> | null = null;

function load() {
  pending ??= api<Partners>("/entegrasyonlar")
    .then((p) => (cache = p))
    .catch(() => null);
  return pending;
}

export function usePartners(): Partners | null {
  const [p, setP] = useState<Partners | null>(cache);
  useEffect(() => {
    if (!cache) load().then((x) => x && setP(x));
  }, []);
  return p;
}

const GENERIC = new Set(["mock"]);
/** "Paycell (simülasyon)" → "Paycell"; adsız (genel) profilde null */
export function partnerName(p: Partners | null, kind: keyof Partners): string | null {
  const part = p?.[kind];
  if (!part || GENERIC.has(part.name)) return null;
  return part.label.replace(/\s*\(simülasyon\)\s*$/, "");
}

/** Metnin içine " (Paycell)" ekler; ad yoksa hiçbir şey yazmaz. Kullanım: "lisanslı ödeme kuruluşu<PartnerTag kind="payment" />" */
export function PartnerTag({ kind }: { kind: keyof Partners }) {
  const name = partnerName(usePartners(), kind);
  return name ? <> ({name})</> : null;
}

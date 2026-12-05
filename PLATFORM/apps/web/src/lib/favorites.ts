"use client";

/** Favori ürünler (MVP: tarayıcıda). Anahtar: th_favs → ürün id dizisi. */
export const FAVS_KEY = "th_favs";

export function readFavs(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(FAVS_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function writeFavs(ids: string[]) {
  localStorage.setItem(FAVS_KEY, JSON.stringify([...new Set(ids)]));
}

export function isFav(id: string) {
  return readFavs().includes(id);
}

/** Ürün sayfasındaki favori butonu için: ekler/çıkarır, yeni durumu döner. */
export function toggleFav(id: string): boolean {
  const cur = readFavs();
  const on = !cur.includes(id);
  writeFavs(on ? [id, ...cur] : cur.filter((x) => x !== id));
  return on;
}

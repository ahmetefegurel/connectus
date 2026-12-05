import Link from "next/link";
import type { ReactNode } from "react";
import { TransparencyPanel } from "./transparency-panel";

// Tüm demo ekranlarının kabuğu. Renkler burada sabit: sistem karanlık modda olsa da
// zemin açık, yazı koyu kalır (globals.css'teki prefers-color-scheme ayarından etkilenmez).
export function Shell({ children, who, wide = false, nav = [] }: { children: ReactNode; who?: string; wide?: boolean; nav?: { href: string; label: string }[] }) {
  return (
    <div className="min-h-screen w-full bg-stone-50 text-neutral-900 [color-scheme:light]">
      <header className="sticky top-0 z-30 border-b border-neutral-200 bg-white/95 backdrop-blur">
        <div className={`mx-auto flex h-14 items-center justify-between px-6 ${wide ? "max-w-6xl" : "max-w-5xl"}`}>
          <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight text-neutral-900">
            <span className="grid h-7 w-7 place-items-center rounded-md bg-neutral-900 text-xs font-bold text-white">CU</span>
            ConnectUs
          </Link>
          <div className="flex items-center gap-5">
            {nav.map((n) => (
              <Link key={n.href} href={n.href} className="text-sm font-medium text-neutral-700 hover:text-neutral-900">
                {n.label}
              </Link>
            ))}
            {who && <span className="hidden text-sm text-neutral-600 lg:inline">{who}</span>}
            <TransparencyPanel />
          </div>
        </div>
      </header>
      <main className={`mx-auto w-full px-6 py-10 pb-24 ${wide ? "max-w-6xl" : "max-w-5xl"}`}>{children}</main>
    </div>
  );
}

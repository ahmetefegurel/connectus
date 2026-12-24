"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useAuth } from "@/lib/store";
import { Icon, type IconName } from "./icons";
import { openOnboarding } from "./onboarding";

interface Item {
  href: string;
  label: string;
  icon: IconName;
  exact?: boolean;
  /** Bu alt yollar başka bir menü öğesine ait (ör. Firmam ≠ Taleplerim) */
  not?: string[];
  /** Bu öğeye ait diğer sayfalar (ör. AI Asistan → /eslestir) */
  also?: string[];
  /** Yalnızca geniş ekranda (telefonda alt çubuk beş öğe) */
  wide?: boolean;
}

/** Sol menü = uygulamanın tek ana menüsü. Her yer bir kez: ayrıntılar "Firmam" içinde. */
const BUYER: Item[] = [
  { href: "/", label: "Keşfet", icon: "home", exact: true },
  { href: "/ajan", label: "AI Asistan", icon: "spark", also: ["/eslestir"] },
  { href: "/?katalog=1", label: "Katalog", icon: "grid", wide: true },
  { href: "/hesabim/teklifler", label: "Taleplerim", icon: "quote" },
  { href: "/mesajlar", label: "Mesajlar", icon: "chat" },
  { href: "/hesabim", label: "Firmam", icon: "store", not: ["/hesabim/teklifler"] },
];

const SELLER: Item[] = [
  { href: "/", label: "Ana sayfa", icon: "home", exact: true },
  { href: "/satici", label: "Firmam", icon: "store", not: ["/satici/teklifler", "/satici/ai"] },
  { href: "/satici/teklifler", label: "Alıcı talepleri", icon: "quote" },
  { href: "/satici/ai", label: "AI Asistan", icon: "spark" },
  { href: "/mesajlar", label: "Mesajlar", icon: "chat" },
];

/** Giriş/kayıt ve yönetim ekranlarında gizlenir. */
export const railHidden = (path: string) => /^\/(yonetim|giris|kayit)(\/|$)/.test(path);

export function SideRail() {
  return (
    <Suspense>
      <Rail />
    </Suspense>
  );
}

function Rail() {
  const path = usePathname();
  // Ana sayfa adresi arama ya da filtreyle açılınca "Katalog" sayılır
  const params = useSearchParams();
  const browsing = path === "/" && params.size > 0;
  const router = useRouter();
  const { me, login } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [switching, setSwitching] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || railHidden(path) || me?.org.type === "PLATFORM") return null;

  const seller = me?.org.type === "SELLER";
  const items = seller ? SELLER : BUYER;
  const under = (p: string) => path === p || path.startsWith(p + "/");
  const active = (i: Item) => (i.wide ? browsing : i.exact ? path === i.href && !(browsing && !seller) : (under(i.href) && !(i.not ?? []).some(under)) || (i.also ?? []).some(under));

  // Demo ortamında alıcı ↔ satıcı görünümü arasında geçiş (aynı firmanın iki paneli gibi)
  const switchView = async () => {
    setSwitching(true);
    try {
      await login(seller ? "admin" : "satici", seller ? "admin" : "satici");
      router.push(seller ? "/" : "/satici");
    } catch {
      router.push("/giris");
    } finally {
      setSwitching(false);
    }
  };

  return (
    <aside className="rail night" aria-label="Hızlı menü">
      <nav className="rail-items">
        {items.map((i) => (
          <Link key={i.href} href={i.href} className={`rail-item${active(i) ? " active" : ""}${i.icon === "spark" ? " rail-ai" : ""}${i.wide ? " rail-wide" : ""}`}>
            <Icon name={i.icon} size={21} />
            <span>{i.label}</span>
          </Link>
        ))}
      </nav>
      <div className="rail-items rail-bottom">
        {me && (
          <button className="rail-item" onClick={switchView} disabled={switching} title="Demo: alıcı ve satıcı paneli arasında geç">
            <Icon name="swap" size={21} />
            <span>{seller ? "Alıcıya geç" : "Satıcıya geç"}</span>
          </button>
        )}
        <button className="rail-item" onClick={() => openOnboarding(seller ? "seller" : me ? "buyer" : undefined)}>
          <Icon name="help" size={21} />
          <span>Nasıl çalışır?</span>
        </button>
      </div>
    </aside>
  );
}

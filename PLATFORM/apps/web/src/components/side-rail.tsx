"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/store";
import { Icon, type IconName } from "./icons";
import { openOnboarding } from "./onboarding";

interface Item {
  href: string;
  label: string;
  icon: IconName;
  exact?: boolean;
}

const BUYER: Item[] = [
  { href: "/", label: "Ana sayfa", icon: "home", exact: true },
  { href: "/ajan", label: "Ajan", icon: "spark" },
  { href: "/eslestir", label: "Eşleştir", icon: "swap" },
  { href: "/hesabim/siparisler", label: "Siparişler", icon: "box" },
  { href: "/hesabim/teklifler", label: "Teklif iste", icon: "quote" },
  { href: "/mesajlar", label: "Mesajlar", icon: "chat" },
  { href: "/hesabim/favoriler", label: "Favoriler", icon: "heart" },
  { href: "/hesabim", label: "Hesabım", icon: "user", exact: true },
];

const SELLER: Item[] = [
  { href: "/satici", label: "Merkez", icon: "home", exact: true },
  { href: "/satici/urun-ekle", label: "Stüdyo", icon: "camera" },
  { href: "/satici/siparisler", label: "Siparişler", icon: "box" },
  { href: "/satici/teklifler", label: "Talepler", icon: "quote" },
  { href: "/satici/ai", label: "AI", icon: "spark" },
  { href: "/mesajlar", label: "Mesajlar", icon: "chat" },
  { href: "/satici/finans", label: "Finans", icon: "wallet" },
  { href: "/satici/urunler", label: "Ürünlerim", icon: "store" },
];

/** Giriş/kayıt ve yönetim ekranlarında gizlenir. */
export const railHidden = (path: string) => /^\/(yonetim|giris|kayit)(\/|$)/.test(path);

export function SideRail() {
  const path = usePathname();
  const router = useRouter();
  const { me, login } = useAuth();
  const [mounted, setMounted] = useState(false);
  const [switching, setSwitching] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || railHidden(path) || me?.org.type === "PLATFORM") return null;

  const seller = me?.org.type === "SELLER";
  const items = seller ? SELLER : BUYER;
  const active = (i: Item) => (i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/"));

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
    <aside className="rail" aria-label="Hızlı menü">
      <nav className="rail-items">
        {items.map((i) => (
          <Link key={i.href} href={i.href} className={`rail-item${active(i) ? " active" : ""}`}>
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

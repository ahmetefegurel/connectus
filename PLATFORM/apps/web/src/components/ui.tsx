"use client";

import { ORDER_STATUS_LABELS, packLabel as sharedPackLabel, type OrderStatus } from "@tedarikhub/shared";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useAuth, useCart, type Me } from "@/lib/store";
import { AiPanel } from "./ai-panel";
import { ThemeToggle } from "./theme-toggle";
import { Icon } from "./icons";
import { Logo } from "./logo";
import { TierBadge } from "./membership";
import { openOnboarding } from "./onboarding";

/** API sahte modelle (AI_PROVIDER=mock) çalışıyorsa görünür uyarı. */
function AiModeBadge() {
  const [mode, setMode] = useState<"mock" | "off" | null>(null);
  useEffect(() => {
    api<{ enabled: boolean; mock?: boolean }>("/ai/status")
      .then((s) => setMode(!s.enabled ? "off" : s.mock ? "mock" : null))
      .catch(() => setMode(null));
  }, []);
  if (mode === "mock")
    return (
      <span className="badge badge-warn" title="AI cevapları kurallı sahte modelden geliyor; gerçek model değil">
        AI test modu
      </span>
    );
  if (mode === "off") return <span className="badge" title="AI_BASE_URL / AI_API_KEY / AI_MODEL ayarlı değil">AI kapalı</span>;
  return null;
}

export function Header() {
  const { me, logout } = useAuth();
  const { lines } = useCart();
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState("");
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // Arama kutusu adres çubuğundaki aramayla senkron kalsın
  useEffect(() => {
    setQ(path === "/satici/teklifler" ? (new URLSearchParams(window.location.search).get("q") ?? "") : "");
  }, [path]);
  // İçerik altından geçmeye başlayınca üst menü sayfadan ayrılır
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const role = me?.org.type;
  // Operasyon hesabı alıcı/satıcı ekranlarında dolaşmaz: yönetim paneline gider (yasal metinler hariç)
  useEffect(() => {
    if (role === "PLATFORM" && !/^\/(yonetim|yasal|giris)(\/|$)/.test(path)) router.replace("/yonetim");
  }, [role, path, router]);
  const sellerSearch = role === "SELLER";
  const showSearch = role !== "PLATFORM" && path !== "/";
  const nl = (href: string, label: ReactNode, exact = false) => (
    <Link href={href} className={path === href || (!exact && href !== "/" && path.startsWith(href)) ? "active" : ""}>
      {label}
    </Link>
  );
  const cart = nl("/sepet", <>Sepet{lines.length > 0 && <span className="cart-pill num">{lines.length}</span>}</>);

  return (
    <header className="header" data-scrolled={scrolled || undefined}>
      <div className="container header-inner">
        <Link href={role === "PLATFORM" ? "/yonetim" : "/"} className="logo" aria-label="Al Götür ana sayfa">
          <Logo />
        </Link>
        {role === "PLATFORM" ? (
          <span className="ops-mark">Operasyon</span>
        ) : (
          <>
            <AiModeBadge />
            {mounted && <AiPanel />}
          </>
        )}
        {showSearch ? (
          <form
            className="search"
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              const t = q.trim();
              if (sellerSearch) router.push(t ? `/satici/teklifler?q=${encodeURIComponent(t)}` : "/satici/teklifler");
              else router.push(t ? `/?q=${encodeURIComponent(t)}` : "/");
            }}
          >
            <Icon name="search" size={17} style={{ color: "var(--ink-3)", flexShrink: 0, marginRight: 8 }} />
            <input
              placeholder={sellerSearch ? "Alıcı taleplerinde ara: sandalye, menteşe, Ankara…" : "Ürün, kategori, şehir veya satıcı ara"}
              aria-label={sellerSearch ? "Alıcı taleplerinde ara" : "Ürün ara"}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <button className="btn btn-primary btn-sm" type="submit">
              Ara
            </button>
          </form>
        ) : (
          <div style={{ flex: 1 }} />
        )}
        <nav className="nav">
          <ThemeToggle />
          {!mounted ? null : role === "PLATFORM" ? (
            <>
              <span className="subtle nav-desktop" style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{me?.user.fullName ?? "Operasyon ekibi"}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => { logout(); router.push("/"); }}>Çıkış</button>
            </>
          ) : role === "SELLER" ? (
            <>
              <span className="subtle nav-desktop" style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{me?.org.legalName}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => { logout(); router.push("/"); }}>Çıkış</button>
            </>
          ) : me ? (
            <>
              <span className="subtle nav-desktop" style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{me.org.legalName}</span>
              {cart}
              <button className="btn btn-ghost btn-sm" onClick={() => { logout(); router.push("/"); }}>Çıkış</button>
            </>
          ) : (
            <>
              <button className="btn btn-ghost btn-sm nav-desktop" onClick={() => openOnboarding()}>
                Nasıl çalışır?
              </button>
              {cart}
              {nl("/giris", "Giriş")}
              <Link href="/kayit" className="btn btn-primary btn-sm">
                <span className="cta-long">Toptancı hesabı aç</span>
                <span className="cta-short">Hesap aç</span>
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

/** "Textured gradients" paletinden, ürün adına göre sabit seçilen kapaklar (fotoğraf yoksa). */
const COVERS = [
  "linear-gradient(165deg, #24150e, #5d2e1c 38%, #a45630 70%, #d38d5c)",
  "linear-gradient(165deg, #1e1a17, #3a312a 40%, #685c50 75%, #a09486)",
  "linear-gradient(165deg, #1a2b49, #486285 45%, #b2b4af 80%, #cda371)",
  "linear-gradient(165deg, #10121e, #2d1827 35%, #7c2d32 70%, #c57b72)",
  "linear-gradient(165deg, #08130f, #15342f 40%, #52664d 75%, #a5a46e)",
  "linear-gradient(165deg, #0f1a30, #253952 40%, #61687b 72%, #b18886)",
  "linear-gradient(165deg, #222836, #3a404e 40%, #747883 72%, #a19e99)",
];

export function Thumb({ title, image, large, kicker, footer }: { title: string; image?: string; large?: boolean; kicker?: string; footer?: ReactNode }) {
  let h = 0;
  for (const ch of title) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (
    <div className={`cover ${large ? "cover-lg" : ""}`} style={{ background: COVERS[h % COVERS.length] }}>
      {image && <img src={image} alt={title} />}
      {!image && (
        <div className="cover-top">
          <span>{kicker ?? "Hazır stok"}</span>
          <span>TR</span>
        </div>
      )}
      {image ? <div /> : <div className="cover-title">{title.split(" ").slice(0, 3).join(" ")}</div>}
      {footer}
    </div>
  );
}

export function SellerBadges({ seller }: { seller: { manufacturerBadge: boolean; sellerKind: string | null; membershipTier?: string | null } }) {
  return (
    <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      <TierBadge tier={seller.membershipTier} />
      {seller.manufacturerBadge ? (
        <span className="badge badge-brand">Üretici · Fabrika</span>
      ) : (
        <span className="badge">{seller.sellerKind === "MANUFACTURER" ? "Üretici" : "Toptancı"}</span>
      )}
      <span className="badge badge-ok">Doğrulanmış</span>
    </span>
  );
}

const STATUS_TONE: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "badge-warn",
  PAID_HELD: "badge-info",
  SHIPPED: "badge-info",
  DELIVERED: "badge-brand",
  DISPUTED: "badge-danger",
  COMPLETED: "badge-ok",
  CANCELLED: "",
};

export function StatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`badge ${STATUS_TONE[status]}`}>{ORDER_STATUS_LABELS[status]}</span>;
}

export function packLabel(p: { packType: string; assortment?: Record<string, number> | null; piecesPerPack: number; unit?: string | null; packName?: string | null }) {
  return sharedPackLabel(p);
}

export function RequireRole({ roles, children }: { roles: Me["org"]["type"][]; children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <div className="empty">Yükleniyor…</div>;
  if (!me)
    return (
      <div className="card empty stack" style={{ maxWidth: 520, margin: "40px auto" }}>
        <p>Bu sayfayı görmek için giriş yapın.</p>
        <div>
          <Link className="btn btn-primary" href="/giris">
            Giriş yap
          </Link>
        </div>
      </div>
    );
  if (!roles.includes(me.org.type))
    return (
      <div className="alert alert-warn" style={{ maxWidth: 620, margin: "40px auto" }}>
        {roles.includes("PLATFORM")
          ? "Bu ekran platform yöneticileri içindir."
          : roles.includes("BUYER") && !roles.includes("SELLER")
            ? "Bu ekran alıcı hesapları içindir."
            : "Bu ekran satıcı hesapları içindir."}
      </div>
    );
  return <>{children}</>;
}

export function RequireBuyer({ children }: { children: ReactNode }) {
  return <RequireRole roles={["BUYER"]}>{children}</RequireRole>;
}

export function ErrorBox({ error }: { error: string | null }) {
  if (!error) return null;
  return <div className="alert alert-error">{error}</div>;
}

/** AI kapalıysa (503 AI_DISABLED) açıklayıcı mesaj. */
export function aiErrorText(e: unknown) {
  const err = e as { code?: string; message?: string };
  // Rıza hataları sunucudan okunur bir mesajla gelir; izin ekranına yönlendiren metni olduğu gibi göster
  if (err?.code === "AI_CONSENT_REQUIRED" || err?.code === "OTHER_PARTY_NO_AI_CONSENT") return err.message ?? "Bu özellik için izin gerekiyor.";
  if (err?.code === "AI_DISABLED") return "AI modeli bu sunucuda yapılandırılmamış. API'yi AI_BASE_URL, AI_API_KEY ve AI_MODEL ile başlatın.";
  return err?.message ?? "Bir hata oluştu";
}

/** Görseli tarayıcıda küçültüp JPEG data URL'e çevirir (modele ve API'ye giden yükü düşürür). */
export async function downscaleImage(file: File, max = 1600, quality = 0.85): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("Görsel okunamadı"));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

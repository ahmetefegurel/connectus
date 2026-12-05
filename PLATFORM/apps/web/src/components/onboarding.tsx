"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/store";
import { Icon, type IconName } from "./icons";

const SEEN_KEY = "th_onboarded_v1";
const EVENT = "th:onboarding";

/** Herhangi bir yerden rehberi açar. */
export function openOnboarding(role?: Role) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: role }));
}

type Role = "buyer" | "seller" | "both";

const STEPS: Record<"buyer" | "seller", { icon: IconName; title: string; text: string }[]> = {
  buyer: [
    { icon: "search", title: "Ara ya da ajana yaz", text: "Üstteki arama ile ürün, kategori, şehir veya satıcı ara. Ya da “120 ahşap sandalye, İnegöl’den” gibi yaz; Tedarik Ajanı uygun ürünleri bulup sepeti hazırlasın. Fotoğrafla da arayabilirsin." },
    { icon: "box", title: "Kademe fiyatı ve minimumu gör", text: "Her ürünün toptan kademeleri, paket içeriği (koli, kutu, palet) ve minimum siparişi açık. Miktarı seç, toplam fiyat KDV dahil anında hesaplanır." },
    { icon: "shield", title: "Güvenceli öde", text: "Kartla (12 taksit) ya da havaleyle öde. Para lisanslı ödeme kuruluşunda bekler; sen “Teslim aldım” deyene kadar satıcıya geçmez. Sorun varsa açılış videosuyla itiraz edersin." },
    { icon: "quote", title: "Aradığını bulamazsan teklif iste", text: "Teklif talebi aç: miktar, hedef fiyat ve termini yaz. Satıcılar teklif versin, fiyat ve süreye göre karşılaştırıp en uygununu seç." },
  ],
  seller: [
    { icon: "camera", title: "Fotoğraftan ürün ekle", text: "Ürün Stüdyosu’nda fotoğrafı yükle; AI başlığı, kategoriyi, özellikleri ve paket yapısını doldurur. Benzer ilanlardan fiyat önerisi alırsın. Kontrol et, yayınla." },
    { icon: "quote", title: "Alıcı taleplerine teklif ver", text: "Alıcıların açık teklif taleplerini sektörüne göre gör, birim fiyat ve termin yazıp teklif ver. Kabul edilirse sipariş ve mesajlaşma başlar." },
    { icon: "truck", title: "Siparişi hazırla ve kargola", text: "Ödeme güvenceye alınınca e-faturayı gir, kargoya ver. Takip numarası alıcıya otomatik gider. Mesajlara AI cevap önerisiyle hızlı yanıt ver." },
    { icon: "wallet", title: "Hakedişini takip et", text: "Alıcı onaylayınca (ya da süre dolunca) para hesabına geçer. Bakiye, kesintiler ve işlem geçmişi Satıcı Merkezi › Finans’ta. Puanın ve yanıt hızın mağaza sayfanda görünür." },
  ],
};

export function Onboarding() {
  const path = usePathname();
  const router = useRouter();
  const { me, loading, login } = useAuth();
  const [open, setOpen] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onOpen = (e: Event) => {
      setRole(((e as CustomEvent).detail as Role | undefined) ?? null);
      setOpen(true);
    };
    window.addEventListener(EVENT, onOpen);
    return () => window.removeEventListener(EVENT, onOpen);
  }, []);

  // İlk ziyarette, giriş yapmamış kullanıcıya ana sayfada bir kez göster
  useEffect(() => {
    if (loading || me || path !== "/") return;
    if (!localStorage.getItem(SEEN_KEY)) setOpen(true);
  }, [loading, me, path]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const close = () => {
    localStorage.setItem(SEEN_KEY, "1");
    setOpen(false);
  };

  const demo = async (as: "buyer" | "seller") => {
    setBusy(true);
    try {
      await login(as === "buyer" ? "admin" : "satici", as === "buyer" ? "admin" : "satici");
      close();
      router.push(as === "buyer" ? "/" : "/satici");
    } catch {
      close();
      router.push("/giris");
    } finally {
      setBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div className="ob-backdrop" role="dialog" aria-modal="true" aria-label="Al Götür nasıl çalışır" onClick={close}>
      <div className="ob-card" onClick={(e) => e.stopPropagation()}>
        <button className="ob-close" onClick={close} aria-label="Kapat">
          ×
        </button>

        {!role ? (
          <div className="stack" style={{ gap: 20 }}>
            <div>
              <span className="eyebrow">Hoş geldin · 1 dakikalık rehber</span>
              <h2 style={{ margin: "8px 0 6px", fontSize: 30 }}>
                Al Götür’de ne <span className="serif">yapmak</span> istiyorsun?
              </h2>
              <p className="muted" style={{ margin: 0 }}>
                Üretici ve toptancılardan güvenceli toptan alım yeri. Seçimine göre adımları gösterelim.
              </p>
            </div>
            <div className="ob-roles">
              <button className="ob-role" onClick={() => setRole("buyer")}>
                <Icon name="cart" size={26} />
                <strong>Toptan almak istiyorum</strong>
                <span>Mobilya mağazası, otel-ofis projesi, atölye, nalbur… Alıcıyım.</span>
              </button>
              <button className="ob-role" onClick={() => setRole("seller")}>
                <Icon name="factory" size={26} />
                <strong>Ürünlerimi satmak istiyorum</strong>
                <span>Üretici, toptancı, hal komisyoncusu… Satıcıyım.</span>
              </button>
              <button className="ob-role" onClick={() => setRole("both")}>
                <Icon name="swap" size={26} />
                <strong>İkisi de</strong>
                <span>Hem hammadde alıp hem ürün satıyorum.</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="stack" style={{ gap: 18 }}>
            <div className="row-between" style={{ alignItems: "flex-end" }}>
              <div>
                <span className="eyebrow">{role === "buyer" ? "Alıcı rehberi" : role === "seller" ? "Satıcı rehberi" : "Alıcı + satıcı"}</span>
                <h2 style={{ margin: "8px 0 0", fontSize: 26 }}>
                  {role === "seller" ? (
                    <>
                      4 adımda <span className="serif">satışa</span> başla
                    </>
                  ) : (
                    <>
                      4 adımda <span className="serif">tedarik</span> et
                    </>
                  )}
                </h2>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => setRole(null)}>
                ← Geri
              </button>
            </div>

            {role === "both" && (
              <div className="alert alert-info" style={{ margin: 0 }}>
                Aynı firma hem alıcı hem satıcı olabilir. Alıcı ve satıcı panelleri ayrıdır; sol menüdeki <strong>Görünüm değiştir</strong> ile
                aralarında geçersin. Arama da role göre değişir: alıcıyken ürün, satıcıyken alıcı talebi ararsın.
              </div>
            )}

            <div className={role === "both" ? "ob-cols" : ""}>
              {(role === "both" ? (["buyer", "seller"] as const) : ([role] as const)).map((r) => (
                <ol key={r} className="ob-steps">
                  {role === "both" && <li className="ob-steps-head">{r === "buyer" ? "Alırken" : "Satarken"}</li>}
                  {STEPS[r].map((s, i) => (
                    <li key={s.title} className="ob-step" style={{ animationDelay: `${i * 70}ms` }}>
                      <span className="ob-num">
                        <Icon name={s.icon} size={18} />
                      </span>
                      <div>
                        <strong>
                          {i + 1}. {s.title}
                        </strong>
                        {role !== "both" && <p className="muted">{s.text}</p>}
                      </div>
                    </li>
                  ))}
                </ol>
              ))}
            </div>

            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              {role !== "seller" && (
                <button className="btn btn-primary" disabled={busy} onClick={() => demo("buyer")}>
                  Demo alıcı olarak dene
                </button>
              )}
              {role !== "buyer" && (
                <button className={`btn ${role === "seller" ? "btn-primary" : "btn-outline"}`} disabled={busy} onClick={() => demo("seller")}>
                  Demo satıcı olarak dene
                </button>
              )}
              <button className="btn btn-ghost" onClick={close}>
                Önce göz atayım
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

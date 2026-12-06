"use client";

import Link from "next/link";
import { useState } from "react";
import { BuyerPlansGrid, PeriodToggle, PlansGrid, PlanTable, usePeriod } from "@/components/membership";
import { useAuth } from "@/lib/store";

/** Herkese açık satıcı paketleri sayfası */
export default function PlansPage() {
  const [period, setPeriod] = usePeriod();
  const { me } = useAuth();
  const seller = me?.org.type === "SELLER";
  const [side, setSide] = useState<"alici" | "satici" | null>(null);
  const show = side ?? (me?.org.type === "BUYER" ? "alici" : "satici");
  return (
    <div className="stack-lg">
      <div className="chips" role="tablist" aria-label="Paket türü">
        <button className={`chip${show === "alici" ? " active" : ""}`} onClick={() => setSide("alici")}>Alıcı paketleri</button>
        <button className={`chip${show === "satici" ? " active" : ""}`} onClick={() => setSide("satici")}>Satıcı paketleri</button>
      </div>
      {show === "alici" ? (
        <>
          <div className="plans-head">
            <span className="eyebrow">Alıcı paketleri</span>
            <h1>
              Ücretsiz başla, ekibinle <span className="serif">daha akıllı</span> satın al.
            </h1>
            <p className="muted">Alıcıdan güvenli ödeme bedeli alınmaz. Paketler talep hacmi, ekip kullanıcıları ve kurumsal satın alma araçları içindir.</p>
          </div>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <PeriodToggle period={period} setPeriod={setPeriod} save={null} />
          </div>
          <BuyerPlansGrid period={period} cta={me?.org.type === "BUYER" ? { href: "/hesabim/uyelik", label: "Paketimi yönet" } : { href: "/kayit", label: "Alıcı hesabı aç" }} />
        </>
      ) : (
        <>
      <div className="plans-head">
        <span className="eyebrow">Satıcı paketleri</span>
        <h1>
          Ücretsiz başla, büyüdükçe <span className="serif">daha az</span> komisyon öde.
        </h1>
        <p className="muted">
          Her pakette teslim onaylı ödeme, e-fatura, AI Ürün Stüdyosu ve alıcı talepleri var. Paket yükseldikçe güvenli ödeme bedeli düşer, aramada öne
          çıkarsın ve limitler kalkar.
        </p>
        <PeriodToggle period={period} setPeriod={setPeriod} />
      </div>
      <PlansGrid period={period} cta={seller ? { href: "/satici/uyelik", label: "Paketimi yönet" } : { href: "/kayit", label: "Satıcı hesabı aç" }} />
      <PlanTable />
      <div className="alert alert-info">
        <strong>Komisyon nasıl hesaplanır?</strong> Güvenli ödeme bedeli yalnızca tamamlanan siparişin mal bedelinden alınır; üyelik ücreti ayrıca
        faturalanır. Ayda 100.000 TL satan bir satıcı Başlangıç’ta 3.500 TL, Altın’da 2.200 TL + 1.990 TL (yıllık) öder: satış büyüdükçe üst paket
        kendini öder. {seller && <Link href="/satici/uyelik"><strong>Kendi satışınla hesapla →</strong></Link>}
      </div>
        </>
      )}
    </div>
  );
}

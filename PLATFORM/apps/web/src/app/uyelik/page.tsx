"use client";

import Link from "next/link";
import { PeriodToggle, PlansGrid, PlanTable, usePeriod } from "@/components/membership";
import { useAuth } from "@/lib/store";

/** Herkese açık satıcı paketleri sayfası */
export default function PlansPage() {
  const [period, setPeriod] = usePeriod();
  const { me } = useAuth();
  const seller = me?.org.type === "SELLER";
  return (
    <div className="stack-lg">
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
        faturalanır. Ayda 100.000 TL satan bir satıcı Başlangıç’ta 3.000 TL, Altın’da 2.000 TL + 1.999 TL (yıllık) öder: satış büyüdükçe üst paket
        kendini öder. {seller && <Link href="/satici/uyelik"><strong>Kendi satışınla hesapla →</strong></Link>}
      </div>
    </div>
  );
}

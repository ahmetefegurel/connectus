"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { PartnerTag, partnerName, usePartners } from "@/lib/partners";

/**
 * GELİŞTİRME SİMÜLASYONU.
 * Prod'da kart ödemesinde kullanıcı PSP'nin 3D Secure sayfasına yönlendirilir ve sonuç PSP webhook'u ile gelir;
 * havalede para sanal IBAN'a düştüğünde PSP webhook'u gönderir. Bu sayfa yalnızca o adımı taklit eder.
 */
function Payment() {
  const { checkoutId } = useParams<{ checkoutId: string }>();
  const sp = useSearchParams();
  const iban = sp.get("iban");
  const total = Number(sp.get("total") ?? 0);
  const vadeDays = sp.get("vade");
  const financed = Number(sp.get("financed") ?? 0);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const partners = usePartners();

  const simulate = async () => {
    try {
      await api(`/dev/psp/complete/${checkoutId}`, { method: "POST" });
      setDone(true);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  if (done) {
    return (
      <div className="card" style={{ maxWidth: 560, margin: "40px auto", textAlign: "center" }}>
        <h1>Ödemeniz alındı ✓</h1>
        <p className="muted">
          Tutar ödeme kuruluşunda<PartnerTag kind="payment" /> bekletiliyor. Satıcı faturayı kesip kargoya verdiğinde bilgilendirileceksiniz.
        </p>
        {vadeDays && (
          <p className="muted">
            Vadeye alınan <span className="num">{formatTL(financed)}</span> finansman ortağınca<PartnerTag kind="financing" /> ödendi. Bu tutarı {vadeDays} gün içinde ortağa ödersiniz.
          </p>
        )}
        <div className="row" style={{ justifyContent: "center", gap: 8, marginTop: 12 }}>
          <Link href="/siparisler" className="btn btn-primary">
            Siparişlerime git
          </Link>
          {vadeDays && (
            <Link href="/hesabim/vadeler" className="btn btn-ghost">
              Vadeli alımlarım
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="card stack" style={{ maxWidth: 560, margin: "40px auto" }}>
      <span className="badge badge-warn" style={{ alignSelf: "flex-start" }}>
        Geliştirme ortamı · {partnerName(partners, "payment") ?? "Ödeme kuruluşu"} simülasyonu
      </span>
      {iban ? (
        <>
          <h1>Havale / EFT ile ödeme</h1>
          <p>Aşağıdaki IBAN’a tam tutarı gönderin. Açıklamaya bir şey yazmanız gerekmez, IBAN size özeldir.</p>
          <div className="card" style={{ background: "var(--paper-2)", boxShadow: "none" }}>
            <div className="subtle">Alıcı: {partnerName(partners, "payment") ?? "Ödeme kuruluşu"} havuz hesabı</div>
            <div className="num" style={{ fontSize: 20, fontWeight: 700, margin: "6px 0" }}>{iban}</div>
            <div>
              Tutar: <strong className="num">{formatTL(total)}</strong>
            </div>
          </div>
          <button className="btn btn-primary" onClick={simulate}>
            Havale geldi (simüle et)
          </button>
        </>
      ) : (
        <>
          <h1>3D Secure ödeme</h1>
          <p className="muted">
            Gerçek ortamda bu adımda ödeme kuruluşunun<PartnerTag kind="payment" /> güvenli kart sayfası açılır. Kart bilgileriniz Al Götür’e hiç gelmez.
          </p>
          <div>
            Tutar: <strong className="num">{formatTL(total)}</strong>
          </div>
          <button className="btn btn-primary" onClick={simulate}>
            3D Secure onayı (simüle et)
          </button>
        </>
      )}
      <ErrorBox error={error} />
    </div>
  );
}

export default function PaymentPage() {
  return (
    <Suspense fallback={<div className="empty">Yükleniyor…</div>}>
      <Payment />
    </Suspense>
  );
}

"use client";

import { buyerPlanFor, formatTL, type MembershipTier } from "@tedarikhub/shared";
import { useState } from "react";
import { fmtDate, Kpi, PageHead, useLoad } from "@/components/dashboard";
import { BuyerPlansGrid, BuyerTierBadge } from "@/components/membership";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface Me {
  tier: MembershipTier;
  period: "MONTHLY" | "YEARLY" | null;
  renewsAt: string | null;
  usage: { activeRfqs: number; maxActiveRfqs: number | null; teamUsers: number | null; maxQuotesPerRfq: number | null };
}

/** Alıcı üyelik paketi: Başlangıç, Gümüş Alıcı, Altın Alıcı */
export default function BuyerPlan() {
  const { data, error, reload } = useLoad<Me>("/buyer-membership/me");
  const [pending, setPending] = useState<MembershipTier | null>(null);
  const [yearly, setYearly] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const plan = data ? buyerPlanFor(data.tier) : null;
  const next = pending ? buyerPlanFor(pending) : null;

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ tier: MembershipTier; charged: number }>("/buyer-membership/subscribe", { body: { tier: pending, period: yearly ? "YEARLY" : "MONTHLY" } });
      setMsg(`${buyerPlanFor(r.tier).name} paketine geçildi.${r.charged ? ` Kayıtlı karttan ${formatTL(r.charged)} + KDV tahsil edildi (demo).` : ""}`);
      setPending(null);
      reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const u = data?.usage;
  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · Alıcı" title="Üyelik" accent="paketim" />
      <ErrorBox error={error ?? err} />
      {msg && <div className="alert alert-ok">{msg}</div>}

      {data && plan && u && (
        <div className="kpi-grid">
          <Kpi accent label="Mevcut paket" value={plan.name.replace(" Alıcı", "")} hint={data.tier === "BASLANGIC" ? "Ücretsiz paket" : <BuyerTierBadge tier={data.tier} />} />
          <Kpi label="Açık teklif talebi" value={<span className="num">{u.activeRfqs} / {u.maxActiveRfqs ?? "∞"}</span>} hint="aynı anda açık tutabileceğin talep" />
          <Kpi label="Talep başına teklif" value={u.maxQuotesPerRfq == null ? "Sınırsız" : String(u.maxQuotesPerRfq)} hint={`Ekip kullanıcısı: ${u.teamUsers ?? "sınırsız"}`} />
          <Kpi label="Yenileme" value={data.renewsAt ? fmtDate(data.renewsAt) : "—"} hint={data.period === "YEARLY" ? "Yıllık ödeme" : data.period === "MONTHLY" ? "Aylık ödeme" : "Ücretsiz paket"} />
        </div>
      )}

      <div className="row-between" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
        <h2 style={{ margin: 0 }}>
          Paketler <span className="serif">ve ayrıcalıklar</span>
        </h2>
        <span className="subtle">Alıcıdan güvenli ödeme bedeli alınmaz; kesinti satıcı tarafındadır.</span>
      </div>
      <BuyerPlansGrid current={data?.tier} onChoose={setPending} busy={busy} />

      {next && (
        <div className="ob-backdrop" onClick={() => setPending(null)}>
          <div className="ob-card" style={{ width: "min(480px, 100%)" }} onClick={(e) => e.stopPropagation()}>
            <span className="eyebrow">Paket değişikliği</span>
            <h2 style={{ margin: "8px 0 12px" }}>{next.name}</h2>
            {next.monthlyPrice > 0 && (
              <div className="period-toggle" role="radiogroup" aria-label="Ödeme dönemi" style={{ marginBottom: 12 }}>
                <button role="radio" aria-checked={!yearly} className={!yearly ? "active" : ""} onClick={() => setYearly(false)}>
                  Aylık
                </button>
                <button role="radio" aria-checked={yearly} className={yearly ? "active" : ""} onClick={() => setYearly(true)}>
                  Yıllık
                </button>
              </div>
            )}
            <table>
              <tbody>
                <tr>
                  <td className="muted">Tutar</td>
                  <td className="r num">{next.monthlyPrice === 0 ? "Ücretsiz" : `${formatTL(yearly ? next.monthlyPrice * 12 : next.monthlyPrice)} + KDV`}</td>
                </tr>
                <tr>
                  <td className="muted">Açık teklif talebi</td>
                  <td className="r num">{next.maxActiveRfqs ?? "Sınırsız"}</td>
                </tr>
                <tr>
                  <td className="muted">Ekip kullanıcısı</td>
                  <td className="r num">{next.teamUsers ?? "Sınırsız"}</td>
                </tr>
              </tbody>
            </table>
            <p className="subtle">Demo: ücret kayıtlı karttan tahsil edilmiş sayılır. Gerçekte ödeme kuruluşunun abonelik altyapısıyla çekilir.</p>
            <div className="row" style={{ gap: 8 }}>
              <button className="btn btn-accent" disabled={busy} onClick={confirm}>
                {busy ? "İşleniyor…" : "Onayla"}
              </button>
              <button className="btn btn-ghost" onClick={() => setPending(null)}>
                Vazgeç
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

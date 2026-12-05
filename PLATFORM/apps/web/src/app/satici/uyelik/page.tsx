"use client";

import { formatTL, planFor, type MembershipTier } from "@tedarikhub/shared";
import { useState } from "react";
import { fmtDate, Kpi, PageHead, useLoad } from "@/components/dashboard";
import { PeriodToggle, PlansGrid, PlanTable, TierBadge, usePeriod } from "@/components/membership";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface Me {
  tier: MembershipTier;
  period: "MONTHLY" | "YEARLY" | null;
  renewsAt: string | null;
  feeRateBps: number;
  usage: { activeProducts: number; maxActiveProducts: number | null; quotesThisMonth: number; monthlyQuotes: number | null };
  last30DaysGross: number;
  compare: { tier: MembershipTier; monthlyCost: number }[];
}

function Usage({ label, used, max }: { label: string; used: number; max: number | null }) {
  const pct = max == null ? 8 : Math.min(100, (used / max) * 100);
  return (
    <div>
      <div className="row-between subtle">
        <span>{label}</span>
        <strong className="num" style={{ color: "var(--ink)" }}>
          {used} / {max ?? "∞"}
        </strong>
      </div>
      <div className="bar-track" style={{ marginTop: 6 }}>
        <div className="bar-fill" style={{ width: `${pct}%`, background: pct > 85 ? "var(--danger)" : undefined }} />
      </div>
    </div>
  );
}

export default function MyPlan() {
  const { data, error, reload } = useLoad<Me>("/membership/me");
  const [period, setPeriod] = usePeriod();
  const [pending, setPending] = useState<MembershipTier | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const confirm = async () => {
    if (!pending) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ tier: MembershipTier; charged: number }>("/membership/subscribe", { body: { tier: pending, period } });
      setMsg(`${planFor(r.tier).name} paketine geçildi.${r.charged ? ` Kayıtlı karttan ${formatTL(r.charged)} + KDV tahsil edildi (demo).` : ""}`);
      setPending(null);
      reload();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const plan = data ? planFor(data.tier) : null;
  const cheapest = data ? [...data.compare].sort((a, b) => a.monthlyCost - b.monthlyCost)[0] : null;
  const pendingPlan = pending ? planFor(pending) : null;

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · Mağaza" title="Üyelik" accent="paketim" />
      <ErrorBox error={error ?? err} />
      {msg && <div className="alert alert-ok">{msg}</div>}

      {data && plan && (
        <>
          <div className="kpi-grid">
            <Kpi accent label="Mevcut paket" value={plan.name.replace(" Tedarikçi", "")} hint={data.tier === "BASLANGIC" ? "Ücretsiz paket" : <TierBadge tier={data.tier} />} />
            <Kpi label="Güvenli ödeme bedeli" value={`%${(data.feeRateBps / 100).toLocaleString("tr-TR")}`} hint="tamamlanan siparişin mal bedelinden" />
            <Kpi label="Yenileme" value={data.renewsAt ? fmtDate(data.renewsAt) : "—"} hint={data.period === "YEARLY" ? "Yıllık ödeme" : data.period === "MONTHLY" ? "Aylık ödeme" : "Ücretsiz paket"} />
            <Kpi label="Son 30 gün satış" value={formatTL(data.last30DaysGross)} hint="maliyet karşılaştırmasında kullanılır" />
          </div>

          <div className="grid-2">
            <div className="card stack">
              <h3 style={{ margin: 0 }}>Kullanım</h3>
              <Usage label="Yayındaki ürün" used={data.usage.activeProducts} max={data.usage.maxActiveProducts} />
              <Usage label="Bu ay verilen geri teklif" used={data.usage.quotesThisMonth} max={data.usage.monthlyQuotes} />
              <p className="subtle" style={{ margin: 0 }}>Limit dolunca yeni ürün yayınlanamaz ve geri teklif verilemez; paket yükseltince hemen açılır.</p>
            </div>
            <div className="card stack">
              <h3 style={{ margin: 0 }}>Senin satışınla aylık maliyet</h3>
              <p className="subtle" style={{ margin: 0 }}>Üyelik ücreti (aylık) + son 30 günlük KDV hariç satışına göre güvenli ödeme bedeli</p>
              {data.compare.map((c) => {
                const p = planFor(c.tier);
                const max = Math.max(...data.compare.map((x) => x.monthlyCost), 1);
                return (
                  <div key={c.tier}>
                    <div className="row-between">
                      <span>
                        {p.name} {c.tier === data.tier && <span className="badge">mevcut</span>} {cheapest?.tier === c.tier && <span className="badge badge-ok">en uygun</span>}
                      </span>
                      <strong className="num">{formatTL(c.monthlyCost)}</strong>
                    </div>
                    <div className="bar-track" style={{ marginTop: 6 }}>
                      <div className="bar-fill" style={{ width: `${(c.monthlyCost / max) * 100}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}

      <div className="row-between" style={{ alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
        <h2 style={{ margin: 0 }}>
          Paketler <span className="serif">ve ayrıcalıklar</span>
        </h2>
        <PeriodToggle period={period} setPeriod={setPeriod} />
      </div>
      <PlansGrid current={data?.tier} period={period} onChoose={setPending} busy={busy} />
      <PlanTable />

      {pendingPlan && (
        <div className="ob-backdrop" onClick={() => setPending(null)}>
          <div className="ob-card" style={{ width: "min(480px, 100%)" }} onClick={(e) => e.stopPropagation()}>
            <span className="eyebrow">Paket değişikliği</span>
            <h2 style={{ margin: "8px 0 12px" }}>{pendingPlan.name}</h2>
            <table>
              <tbody>
                <tr>
                  <td className="muted">Dönem</td>
                  <td className="r">{pendingPlan.monthlyPrice === 0 ? "—" : period === "YEARLY" ? "Yıllık" : "Aylık"}</td>
                </tr>
                <tr>
                  <td className="muted">Tutar</td>
                  <td className="r num">
                    {pendingPlan.monthlyPrice === 0
                      ? "Ücretsiz"
                      : `${formatTL(period === "YEARLY" ? pendingPlan.yearlyMonthlyPrice * 12 : pendingPlan.monthlyPrice)} + KDV`}
                  </td>
                </tr>
                <tr>
                  <td className="muted">Yeni güvenli ödeme bedeli</td>
                  <td className="r num">%{(pendingPlan.feeRateBps / 100).toLocaleString("tr-TR")}</td>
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

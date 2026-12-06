"use client";

import { BUYER_PLANS, formatTL, MEMBERSHIP_PLANS, planFor, TIER_RANK, type MembershipPlan, type MembershipTier } from "@tedarikhub/shared";
import Link from "next/link";
import { useState } from "react";
import { Icon } from "./icons";

export function TierBadge({ tier }: { tier?: string | null }) {
  if (tier === "ALTIN") return <span className="badge tier-gold">★ Altın Paket</span>;
  if (tier === "GUMUS") return <span className="badge tier-silver">◆ Gümüş Paket</span>;
  return null;
}

export type Period = "MONTHLY" | "YEARLY";

export function PeriodToggle({ period, setPeriod, save = "%20 indirim" }: { period: Period; setPeriod: (p: Period) => void; save?: string | null }) {
  return (
    <div className="period-toggle" role="radiogroup" aria-label="Ödeme dönemi">
      <button role="radio" aria-checked={period === "MONTHLY"} className={period === "MONTHLY" ? "active" : ""} onClick={() => setPeriod("MONTHLY")}>
        Aylık
      </button>
      <button role="radio" aria-checked={period === "YEARLY"} className={period === "YEARLY" ? "active" : ""} onClick={() => setPeriod("YEARLY")}>
        Yıllık {save && <span className="save">{save}</span>}
      </button>
    </div>
  );
}

const ROWS: { label: string; get: (p: MembershipPlan) => string }[] = [
  { label: "Güvenli ödeme bedeli (komisyon)", get: (p) => `%${(p.feeRateBps / 100).toLocaleString("tr-TR")}` },
  { label: "Yayındaki ürün", get: (p) => (p.maxActiveProducts == null ? "Sınırsız" : String(p.maxActiveProducts)) },
  { label: "Aylık geri teklif hakkı", get: (p) => (p.monthlyQuotes == null ? "Sınırsız" : String(p.monthlyQuotes)) },
  { label: "Arama sıralaması", get: (p) => (p.searchBoost > 1 ? `+%${Math.round((p.searchBoost - 1) * 100)}` : "Standart") },
  { label: "Ana sayfa vitrini", get: (p) => (p.homepageShowcase ? "Var" : "—") },
  { label: "Rozet", get: (p) => p.badge ?? "—" },
];

export function PlansGrid({
  current,
  period,
  onChoose,
  busy,
  cta,
}: {
  current?: MembershipTier | null;
  period: Period;
  onChoose?: (tier: MembershipTier) => void;
  busy?: boolean;
  /** Satıcı değilse gösterilecek bağlantı */
  cta?: { href: string; label: string };
}) {
  return (
    <div className="plans">
      {MEMBERSHIP_PLANS.map((p) => {
        const price = period === "YEARLY" ? p.yearlyMonthlyPrice : p.monthlyPrice;
        const isCurrent = current === p.tier;
        const featured = p.tier === "ALTIN";
        return (
          <div key={p.tier} className={`plan${featured ? " plan-featured plan-gold copper" : ""}${p.tier === "GUMUS" ? " plan-silver" : ""}${isCurrent ? " plan-current" : ""}`}>
            <div className="row-between">
              <span className="eyebrow">{p.tagline}</span>
              {isCurrent && <span className="badge badge-ok">Mevcut paket</span>}
              {!isCurrent && featured && <span className="badge badge-brand">En çok kazandıran</span>}
            </div>
            <h3 className="plan-name">{p.name}</h3>
            <div className="plan-price">
              {price === 0 ? (
                <strong>Ücretsiz</strong>
              ) : (
                <>
                  <strong className="num">{formatTL(price).replace(",00", "")}</strong>
                  <span>/ay + KDV</span>
                </>
              )}
            </div>
            <div className="plan-sub">{price === 0 ? "Kart gerekmez" : period === "YEARLY" ? `Yıllık ${formatTL(price * 12).replace(",00", "")} tek ödeme` : "Aylık yenilenir, istediğin an iptal"}</div>
            <ul className="plan-perks">
              {p.perks.map((x) => (
                <li key={x}>
                  <Icon name="check" size={16} /> {x}
                </li>
              ))}
            </ul>
            {onChoose ? (
              <button
                className={`btn btn-block ${featured ? "btn-light" : isCurrent ? "" : "btn-primary"}`}
                disabled={isCurrent || busy}
                onClick={() => onChoose(p.tier)}
              >
                {isCurrent ? "Kullanıyorsun" : current && TIER_RANK[p.tier] < TIER_RANK[current] ? "Bu pakete geç" : "Yükselt"}
              </button>
            ) : cta ? (
              <Link href={cta.href} className={`btn btn-block ${featured ? "btn-light" : "btn-primary"}`}>
                {cta.label}
              </Link>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function PlanTable() {
  return (
    <div className="card" style={{ overflowX: "auto" }}>
      <table>
        <thead>
          <tr>
            <th>Karşılaştır</th>
            {MEMBERSHIP_PLANS.map((p) => (
              <th key={p.tier} className="r">
                {p.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.label}>
              <td className="muted">{r.label}</td>
              {MEMBERSHIP_PLANS.map((p) => (
                <td key={p.tier} className="r num">
                  {r.get(p)}
                </td>
              ))}
            </tr>
          ))}
          <tr>
            <td className="muted">AI Ürün Stüdyosu, AI cevap önerisi, teslim onaylı ödeme, e-fatura</td>
            {MEMBERSHIP_PLANS.map((p) => (
              <td key={p.tier} className="r">
                Var
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function usePeriod() {
  return useState<Period>("MONTHLY");
}

export { planFor };

export function BuyerTierBadge({ tier }: { tier?: string | null }) {
  if (tier === "ALTIN") return <span className="badge tier-gold">★ Altın Paket</span>;
  if (tier === "GUMUS") return <span className="badge tier-silver">◆ Gümüş Paket</span>;
  return null;
}

/** Alıcı paketleri: satıcı paketleri gibi aylık fiyat; yıllıkta %20 indirimli aylık karşılık, yıllık faturalanır */
export function BuyerPlansGrid({
  current,
  onChoose,
  busy,
  cta,
  period = "MONTHLY",
}: {
  period?: Period;
  current?: MembershipTier | null;
  onChoose?: (tier: MembershipTier) => void;
  busy?: boolean;
  cta?: { href: string; label: string };
}) {
  return (
    <div className="plans">
      {BUYER_PLANS.map((p) => {
        const isCurrent = current === p.tier;
        const featured = p.tier === "ALTIN";
        const price = period === "YEARLY" ? p.yearlyMonthlyPrice : p.monthlyPrice;
        return (
          <div key={p.tier} className={`plan${featured ? " plan-featured plan-gold copper" : ""}${p.tier === "GUMUS" ? " plan-silver" : ""}${isCurrent ? " plan-current" : ""}`}>
            <div className="row-between">
              <span className="eyebrow">{p.tagline}</span>
              {isCurrent && <span className="badge badge-ok">Mevcut paket</span>}
              {!isCurrent && p.highlight && <span className="badge badge-brand">{p.highlight}</span>}
            </div>
            <h3 className="plan-name">{p.name}</h3>
            <div className="plan-price">
              {price === 0 ? (
                <strong>Ücretsiz</strong>
              ) : (
                <>
                  <strong className="num">{formatTL(price).replace(",00", "")}</strong>
                  <span>/ay + KDV</span>
                </>
              )}
            </div>
            <div className="plan-sub">
              {price === 0 ? "Kart gerekmez" : period === "YEARLY" ? `Yıllık ${formatTL(price * 12).replace(",00", "")} tek ödeme` : "Aylık yenilenir, istediğin an iptal"}
            </div>
            <ul className="plan-perks">
              {p.perks.map((x) => (
                <li key={x}>
                  <Icon name="check" size={16} /> {x}
                </li>
              ))}
            </ul>
            {onChoose ? (
              <button
                className={`btn btn-block ${featured ? "btn-light" : isCurrent ? "" : "btn-primary"}`}
                disabled={isCurrent || busy}
                onClick={() => onChoose(p.tier)}
              >
                {isCurrent ? "Kullanıyorsun" : current && TIER_RANK[p.tier] < TIER_RANK[current] ? "Bu pakete geç" : "Yükselt"}
              </button>
            ) : cta ? (
              <Link href={cta.href} className={`btn btn-block ${featured ? "btn-light" : "btn-primary"}`}>
                {cta.label}
              </Link>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

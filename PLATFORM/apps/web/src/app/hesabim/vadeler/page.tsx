"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { fmtDate, Kpi, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { dueText, PLAN_TONE, type BuyerVade, type Repayment, type VadePlan } from "@/lib/vade";
import { PartnerTag, partnerName, usePartners } from "@/lib/partners";

function PlanCard({ p, canSimulate, onPaid, fresh }: { p: VadePlan; canSimulate: boolean; onPaid: () => void; fresh: boolean }) {
  const [rep, setRep] = useState<Repayment | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const open = !!p.payoff;

  async function startPay() {
    setBusy(true);
    setError(null);
    try {
      setRep(await api<Repayment>(`/vade/planlar/${p.id}/odeme`, { method: "POST" }));
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  async function simulate() {
    setBusy(true);
    setError(null);
    try {
      await api(`/dev/vade/odeme/${p.id}`, { method: "POST" });
      setRep(null);
      onPaid();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className={`card vade-plan st-${p.status}${fresh ? " fresh" : ""}`}>
      <div className="vade-plan-top">
        <div>
          <div className="vade-plan-amount num">{formatTL(open ? p.payoff!.total : p.paidAmount || p.financed)}</div>
          <div className="subtle">
            {p.termDays} gün vade · son ödeme {fmtDate(p.dueDate)}
            {dueText(p) && <strong className={p.status === "ACTIVE" ? "" : "vade-late"}> · {dueText(p)}</strong>}
          </div>
        </div>
        <span className={`badge ${PLAN_TONE[p.status]}`}>{p.statusLabel}</span>
      </div>

      {open && (
        <table className="vade-break">
          <tbody>
            <tr>
              <td className="muted">Anapara</td>
              <td className="r num">{formatTL(p.payoff!.principal)}</td>
            </tr>
            <tr>
              <td className="muted">
                Vade farkı
                {p.payoff!.saved > 0 && <div className="subtle">Bugün öderseniz {formatTL(p.payoff!.saved)} daha az</div>}
              </td>
              <td className="r num">{formatTL(p.payoff!.fee)}</td>
            </tr>
            {p.payoff!.lateFee > 0 && (
              <tr>
                <td className="muted">Gecikme faizi ({p.payoff!.daysLate} gün)</td>
                <td className="r num">{formatTL(p.payoff!.lateFee)}</td>
              </tr>
            )}
            <tr>
              <td>
                <strong>Bugün kapatma tutarı</strong>
              </td>
              <td className="r num">
                <strong>{formatTL(p.payoff!.total)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
      )}

      {p.status === "PAID" && (
        <p className="subtle" style={{ margin: 0 }}>
          {fmtDate(p.paidAt)} tarihinde {p.onTime ? "zamanında" : "gecikmeli"} ödendi · vade farkı {formatTL(p.feePaid)}
          {p.lateFeePaid > 0 && ` · gecikme faizi ${formatTL(p.lateFeePaid)}`}
        </p>
      )}
      {p.status === "CLOSED" && (
        <p className="subtle" style={{ margin: 0 }}>
          Siparişler iade edildiği için borç kapandı; iade tutarı finansman ortağına gitti.
        </p>
      )}

      <ul className="vade-plan-orders">
        {p.orders.map((o) => (
          <li key={o.id}>
            <Link href={`/siparisler/${o.id}`}>{o.orderNo}</Link>
            <span className="subtle">{o.sellerName}</span>
            <span className="num">
              {formatTL(o.financed)}
              {o.reduced > 0 && <span className="subtle"> · iadeyle {formatTL(o.reduced)} düştü</span>}
            </span>
          </li>
        ))}
      </ul>

      {open && !rep && (
        <div className="row" style={{ gap: 8 }}>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={startPay}>
            {p.status === "ACTIVE" && (p.daysToDue ?? 0) > 0 ? "Erken öde" : "Şimdi öde"}
          </button>
        </div>
      )}
      {rep && (
        <div className="vade-iban">
          <div className="subtle">Finansman ortağının<PartnerTag kind="financing" /> size özel IBAN’ı · bugün için geçerli tutar</div>
          <div className="num vade-iban-no">{rep.iban}</div>
          <div>
            Tutar: <strong className="num">{formatTL(rep.amount)}</strong>
            <span className="subtle"> · tutar her gün yeniden hesaplanır, ödemeyi aynı gün yapın</span>
          </div>
          {canSimulate && (
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={simulate} style={{ justifySelf: "start" }}>
              Demo: ödeme geldi say
            </button>
          )}
        </div>
      )}
      <ErrorBox error={error} />

      {p.reminders.length > 0 && (
        <details className="vade-rem">
          <summary>Hatırlatmalar ({p.reminders.length})</summary>
          <ul>
            {p.reminders.map((r) => (
              <li key={r.kind}>
                <span className="subtle">{fmtDate(r.at)}</span> {r.text}
              </li>
            ))}
          </ul>
          <ChannelNote />
        </details>
      )}
    </article>
  );
}

/** Hatırlatmaların telefona hangi kanaldan gittiği (Turkcell profilinde BiP) */
function ChannelNote() {
  const ch = partnerName(usePartners(), "notifier");
  return ch ? <p className="subtle" style={{ margin: "6px 0 0" }}>Hatırlatmalar {ch} mesajı olarak firmanızın kayıtlı cep telefonuna da gönderilir.</p> : null;
}

function BuyerVadePage() {
  const fresh = useSearchParams().get("yeni");
  const { data, error, reload } = useLoad<BuyerVade>("/vade/planlar");
  const s = data?.summary;

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · Finans" title="Vadeli" accent="alımlarım" />
      <ErrorBox error={error} />
      {fresh && <div className="alert alert-ok">Siparişiniz vadeli olarak oluşturuldu. Satıcıya ödemeyi finansman ortağı<PartnerTag kind="financing" /> yaptı; siz aşağıdaki tarihe kadar ödersiniz.</div>}

      <div className="kpi-grid">
        <Kpi label="Açık vadeli borç" value={s ? formatTL(s.outstanding) : "…"} hint={s ? `${s.open} açık vade` : undefined} accent />
        <Kpi
          label="Sıradaki ödeme"
          value={s ? (s.next ? formatTL(s.next.amount) : "—") : "…"}
          hint={s?.next ? `${fmtDate(s.next.dueDate)} · ${s.next.daysToDue} gün kaldı` : "Yaklaşan ödeme yok"}
        />
        <Kpi label="Bugün kapatırsanız" value={s ? formatTL(s.payoffToday) : "…"} hint="Erken ödemede vade farkı azalır" />
        <Kpi
          label="Ödeme geçmişi"
          value={s ? <span className="num">{s.paidOnTime + s.paidLate}</span> : "…"}
          hint={s ? `${s.paidOnTime} zamanında · ${s.paidLate} gecikmeli` : undefined}
        />
      </div>

      {s && s.overdue > 0 && (
        <div className="alert alert-error">
          Vadesi geçmiş ödemeniz var. Ödenene kadar yeni siparişlerde vadeli alım kapalı ve her gün gecikme faizi işliyor.
        </div>
      )}

      {data && data.plans.length === 0 && (
        <div className="card empty">
          Henüz vadeli alımınız yok. Sepette “Bu siparişi vadeli öde”yi seçerek vadeli sipariş verebilirsiniz.
          <div style={{ marginTop: 12 }}>
            <Link className="btn btn-primary" href="/sepet">
              Sepete git
            </Link>
          </div>
        </div>
      )}
      {data && data.plans.length > 0 && (
        <div className="vade-plans">
          {data.plans.map((p) => (
            <PlanCard key={p.id} p={p} canSimulate={data.canSimulate} onPaid={reload} fresh={!!fresh && p.status === "ACTIVE"} />
          ))}
        </div>
      )}

      {data && (
        <div className="card stack">
          <div className="eyebrow">Vadeli alım nasıl işler?</div>
          <div className="steps-h">
            <div>
              <span className="eyebrow">1 · Sipariş</span>Sepette vadeyi seçersiniz. Vadeye alınan kısmı finansman ortağı<PartnerTag kind="financing" /> satıcıya hemen öder, sipariş peşin alınmış gibi ilerler.
            </div>
            <div>
              <span className="eyebrow">2 · Hatırlatma</span>Vadeden 7 gün ve 1 gün önce, vade günü ve gecikmede hatırlatma alırsınız.
            </div>
            <div>
              <span className="eyebrow">3 · Ödeme</span>Size özel IBAN’a ödersiniz. Erken öderseniz vade farkı geçen gün kadar alınır (en az {data.policy.minFeeDays} gün).
            </div>
            <div>
              <span className="eyebrow">4 · Gecikme</span>Gecikmede günlük %{(data.policy.lateDailyRate * 100).toFixed(2)} faiz işler, vadeli alım kapanır. {data.policy.collectionAfterDays} günü geçen borç ortağın tahsilatına devredilir.
            </div>
          </div>
          <p className="subtle" style={{ margin: 0 }}>Bir sipariş iade edilirse iade tutarı önce bu borçtan düşülür.</p>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div className="empty">Yükleniyor…</div>}>
      <BuyerVadePage />
    </Suspense>
  );
}

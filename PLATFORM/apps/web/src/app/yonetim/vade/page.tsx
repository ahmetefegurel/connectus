"use client";

import { formatTL } from "@tedarikhub/shared";
import { useCallback, useEffect, useState } from "react";
import { Kpi } from "@/components/dashboard";
import { fmtDay, OpsHeader, useOps } from "@/components/ops/shell";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { dueText, PLAN_TONE, type VadePlan } from "@/lib/vade";

interface Portfolio {
  summary: {
    open: number;
    outstanding: number;
    dueIn7: number;
    overdue: number;
    overdueAmount: number;
    collection: number;
    collectionAmount: number;
    paid: number;
    onTimeRate: number | null;
    feeEarned: number;
    lateFeeEarned: number;
    financedTotal: number;
  };
  plans: (VadePlan & { buyer: { id: string; name: string } })[];
  policy: { minFeeDays: number; lateDailyRate: number; collectionAfterDays: number; reminders: number[] };
  canSimulate: boolean;
}
type Filter = "acik" | "geciken" | "kapanan";
const FILTERS: { id: Filter; label: string; test: (p: VadePlan) => boolean }[] = [
  { id: "acik", label: "Açık", test: (p) => !!p.payoff },
  { id: "geciken", label: "Geciken", test: (p) => p.status === "OVERDUE" || p.status === "COLLECTION" },
  { id: "kapanan", label: "Kapanan", test: (p) => !p.payoff },
];

export default function OpsVadePage() {
  const { refresh } = useOps();
  const [data, setData] = useState<Portfolio | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("acik");
  const load = useCallback(() => {
    api<Portfolio>("/admin/vade").then(setData).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  async function act(key: string, path: string, body?: object, done?: (r: any) => string) {
    setBusy(key);
    setError(null);
    setMsg(null);
    try {
      const r = await api(path, { method: "POST", body });
      setMsg(done ? done(r) : null);
      load();
      refresh();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }
  const jobText = (r: { checked: number; overdue: number; collection: number; reminders: number }) =>
    `${r.checked} açık vade kontrol edildi: ${r.reminders} hatırlatma, ${r.overdue} yeni gecikme, ${r.collection} tahsilata devir.`;

  const s = data?.summary;
  const shown = data?.plans.filter(FILTERS.find((f) => f.id === filter)!.test) ?? [];

  return (
    <div className="stack-lg">
      <OpsHeader
        title="Vadeli alımlar"
        lead="Finansman ortağının ödediği vadeli alımlar, geri ödemeler ve gecikmeler. Hatırlatmalar ve gecikme takibi her saat kendiliğinden çalışır."
        action={
          <button className="btn btn-ghost btn-sm" disabled={busy === "job"} onClick={() => act("job", "/admin/vade/calistir", undefined, jobText)}>
            Takibi şimdi çalıştır
          </button>
        }
      />
      <ErrorBox error={error} />
      {msg && <div className="alert alert-ok">{msg}</div>}

      <div className="kpi-grid">
        <Kpi label="Açık vadeli borç" value={s ? formatTL(s.outstanding) : "…"} hint={s ? `${s.open} açık vade · ${s.dueIn7} tanesi 7 gün içinde` : undefined} accent icon="wallet" />
        <Kpi
          label="Vadesi geçen"
          value={s ? formatTL(s.overdueAmount) : "…"}
          hint={s ? `${s.overdue} vade · ${s.collection} tahsilatta (${formatTL(s.collectionAmount)})` : undefined}
          icon="clock"
        />
        <Kpi
          label="Zamanında ödeme"
          value={s ? (s.onTimeRate == null ? "—" : `%${Math.round(s.onTimeRate * 100)}`) : "…"}
          hint={s ? `${s.paid} kapanan vade` : undefined}
          icon="check"
        />
        <Kpi label="Vade farkı geliri" value={s ? formatTL(s.feeEarned + s.lateFeeEarned) : "…"} hint={s ? `Gecikme faizi ${formatTL(s.lateFeeEarned)} · ortağa geçer` : undefined} icon="chart" />
      </div>

      {data && (
        <div className="op-how">
          <div className="op-how-item">
            <strong>Hatırlatma</strong>
            <span>
              Vadeden {data.policy.reminders.filter((d) => d < 0).map((d) => -d).join(" ve ")} gün önce, vade günü ve gecikmenin{" "}
              {data.policy.reminders.filter((d) => d > 0).join(", ")}. gününde alıcıya hatırlatma gider.
            </span>
          </div>
          <div className="op-how-item">
            <strong>Gecikme</strong>
            <span>Vade geçince günlük %{(data.policy.lateDailyRate * 100).toFixed(2)} faiz işler ve alıcının vadeli alımı kapanır. Ödeyince yeniden açılır.</span>
          </div>
          <div className="op-how-item">
            <strong>Tahsilat</strong>
            <span>{data.policy.collectionAfterDays} günü geçen borç finansman ortağının tahsilatına devredilir; alıcı 12 ay vadeli alım yapamaz.</span>
          </div>
        </div>
      )}

      {!data && !error && <div className="card empty">Yükleniyor…</div>}

      {data && (
        <section className="stack">
          <div className="row-between" style={{ flexWrap: "wrap", gap: 8 }}>
            <div className="chips">
              {FILTERS.map((f) => (
                <button key={f.id} type="button" className={`chip ${filter === f.id ? "active" : ""}`} onClick={() => setFilter(f.id)}>
                  {f.label} · <span className="num">{data.plans.filter(f.test).length}</span>
                </button>
              ))}
            </div>
            {data.canSimulate && <span className="subtle">Demo düğmeleri zamanı ileri sarar; yalnızca geliştirme ortamında görünür.</span>}
          </div>

          {data.plans.length === 0 ? (
            <div className="card empty">
              Henüz vadeli alım yok. Alıcı hesabıyla sepette “Bu siparişi vadeli öde”yi seçip sipariş verince burada görünür.
            </div>
          ) : shown.length === 0 ? (
            <div className="card empty">Bu grupta vade yok.</div>
          ) : (
            <div className="vade-plans">
              {shown.map((p) => (
                <article key={p.id} className={`card vade-plan st-${p.status}`}>
                  <div className="vade-plan-top">
                    <div>
                      <strong>{p.buyer.name}</strong>
                      <div className="subtle">
                        {formatTL(p.financed)} · {p.termDays} gün · son ödeme {fmtDay(p.dueDate)}
                        {dueText(p) && <strong className={p.status === "ACTIVE" ? "" : "vade-late"}> · {dueText(p)}</strong>}
                      </div>
                    </div>
                    <span className={`badge ${PLAN_TONE[p.status]}`}>{p.statusLabel}</span>
                  </div>
                  <div className="vade-plan-line">
                    {p.payoff ? (
                      <>
                        Bugün kapatma: <strong className="num">{formatTL(p.payoff.total)}</strong>
                        {p.payoff.lateFee > 0 && <span className="subtle"> · gecikme faizi {formatTL(p.payoff.lateFee)}</span>}
                      </>
                    ) : p.status === "PAID" ? (
                      <>
                        {fmtDay(p.paidAt)} · {p.onTime ? "zamanında" : "gecikmeli"} ödendi: <strong className="num">{formatTL(p.paidAmount)}</strong>
                      </>
                    ) : (
                      <>İadeyle kapandı</>
                    )}
                  </div>
                  <ul className="vade-plan-orders">
                    {p.orders.map((o) => (
                      <li key={o.id}>
                        <span className="mono">{o.orderNo}</span>
                        <span className="subtle">{o.sellerName}</span>
                        <span className="num">{formatTL(o.financed)}</span>
                      </li>
                    ))}
                  </ul>
                  {p.reminders[0] && (
                    <div className="subtle vade-plan-rem">
                      Son hatırlatma ({fmtDay(p.reminders[0].at)}): {p.reminders[0].text}
                    </div>
                  )}
                  {data.canSimulate && p.payoff && (
                    <div className="op-line-actions">
                      <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => act(p.id, `/admin/vade/${p.id}/ileri-sar`, { days: 7 }, jobText)}>
                        Demo: 7 gün ileri
                      </button>
                      {p.status === "ACTIVE" && (p.daysToDue ?? 0) > 0 && (
                        <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => act(p.id, `/admin/vade/${p.id}/ileri-sar`, { days: (p.daysToDue ?? 0) + 1 }, jobText)}>
                          Demo: vadeyi geçir
                        </button>
                      )}
                      <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => act(p.id, `/admin/vade/${p.id}/ileri-sar`, { days: 31 }, jobText)}>
                        Demo: 31 gün ileri
                      </button>
                      <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => act(p.id, `/admin/vade/${p.id}/odendi`, undefined, () => "Geri ödeme alındı, vade kapandı.")}>
                        Demo: ödendi say
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

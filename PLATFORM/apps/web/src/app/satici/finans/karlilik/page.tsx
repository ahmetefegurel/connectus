"use client";

import { formatTL } from "@tedarikhub/shared";
import { useEffect, useState } from "react";
import { fmtBps, Kpi, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

type Line = { key: string; label: string; amount: number; total?: boolean; bps?: number; note?: string; hint?: string };
type Settings = { monthlyOpex: number; logisticsBps: number; monthlyDepreciation: number; taxType: "SAHIS" | "LTD" };
type Pnl = {
  days: number;
  orders: number;
  settings: Settings;
  lines: Line[];
  kpis: {
    netSales: number;
    grossMarginBps: number;
    ebitda: number;
    ebitdaMarginBps: number;
    netProfit: number;
    netMarginBps: number;
    avgOrderNet: number;
    repeatBuyerBps: number;
    disputeRateBps: number;
    cashCycleDays: number | null;
    pendingPayout: number;
  };
  vat: { output: number; inputGoods: number; inputPlatform: number; payable: number };
  tax: {
    year: number;
    type: "SAHIS" | "LTD";
    annualProfit: number;
    marginalRateBps: number;
    sahis: { annual: number; period: number };
    ltd: { annual: number; period: number; rateBps: number; dividendWithholdingBps: number };
    breakEvenAnnual: number;
    stopajWithheld: number;
    deductible: { label: string; amount: number }[];
  };
};

const PERIODS = [
  { days: 30, label: "30 gün" },
  { days: 90, label: "90 gün" },
  { days: 365, label: "12 ay" },
];
const tl = (k: number) => formatTL(k).replace(",00", "");
const signed = (k: number) => (k < 0 ? `−${tl(-k)}` : tl(k));

export default function Profitability() {
  const [days, setDays] = useState(30);
  const { data: p, error, reload } = useLoad<Pnl>(`/dashboard/seller/pnl?days=${days}`);
  const net = p?.kpis.netSales ?? 0;

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Satıcı Merkezi · Finans" title="Kârlılık ve" accent="vergi">
        <div className="chips">
          {PERIODS.map((x) => (
            <button key={x.days} className={`chip ${days === x.days ? "active" : ""}`} onClick={() => setDays(x.days)}>
              {x.label}
            </button>
          ))}
        </div>
      </PageHead>
      <ErrorBox error={error} />

      <div className="kpi-grid">
        <Kpi label="Net satış (KDV hariç)" value={p ? tl(p.kpis.netSales) : "…"} hint={p ? `${p.orders} sipariş · ort. ${tl(p.kpis.avgOrderNet)}` : undefined} />
        <Kpi label="Brüt kâr marjı" value={p ? fmtBps(p.kpis.grossMarginBps) : "…"} hint="Net satış − satılan malın maliyeti" />
        <Kpi accent label="FAVÖK" value={p ? signed(p.kpis.ebitda) : "…"} hint={p ? `FAVÖK marjı ${fmtBps(p.kpis.ebitdaMarginBps)}` : undefined} />
        <Kpi label="Net kâr" value={p ? signed(p.kpis.netProfit) : "…"} hint={p ? `Net marj ${fmtBps(p.kpis.netMarginBps)} · vergi sonrası` : undefined} />
      </div>

      <div className="grid-2" style={{ alignItems: "start", gridTemplateColumns: "minmax(0, 1.35fr) minmax(0, 1fr)" }}>
        <div className="card stack">
          <div className="row-between">
            <h3 style={{ margin: 0 }}>Gelir tablosu</h3>
            <span className="subtle">Son {days} gün · tutarlar KDV hariç</span>
          </div>
          <table className="pnl">
            <thead>
              <tr>
                <th>Kalem</th>
                <th className="r">Tutar</th>
                <th className="r">Net satışa oranı</th>
              </tr>
            </thead>
            <tbody>
              {p?.lines.map((l) => (
                <tr key={l.key} className={l.total ? `pnl-total${l.key === "ebitda" ? " pnl-key" : ""}` : ""}>
                  <td>
                    {l.label}
                    {l.hint && <div className="subtle">{l.hint}</div>}
                    {l.note && <div className="subtle">{l.note}</div>}
                  </td>
                  <td className={`r num ${l.amount < 0 ? "neg" : ""}`}>{signed(l.amount)}</td>
                  <td className="r num muted">{l.bps != null && net ? (l.bps < 0 ? `−${fmtBps(-l.bps)}` : fmtBps(l.bps)) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {p && <Waterfall lines={p.lines} />}
        </div>

        <div className="stack">
          {p && <TaxAssistant p={p} />}
          {p && <Assumptions settings={p.settings} onSaved={reload} />}
        </div>
      </div>

      {p && (
        <div className="kpi-grid">
          <Kpi label="Nakde dönüş süresi" value={p.kpis.cashCycleDays != null ? `${p.kpis.cashCycleDays.toLocaleString("tr-TR")} gün` : "—"} hint="Ödemeden hakedişe ortalama" />
          <Kpi label="Bekleyen hakediş" value={tl(p.kpis.pendingPayout)} hint="Güvencede, teslim onayı bekliyor" />
          <Kpi label="Tekrar eden alıcı" value={fmtBps(p.kpis.repeatBuyerBps)} hint="Dönemde birden çok sipariş veren" />
          <Kpi label="İtiraz / iade oranı" value={fmtBps(p.kpis.disputeRateBps)} hint="Sipariş adedine göre" />
        </div>
      )}
    </div>
  );
}

/** Net satıştan net kâra şelale */
function Waterfall({ lines }: { lines: Line[] }) {
  const m = new Map(lines.map((l) => [l.key, l.amount]));
  const g = (k: string) => m.get(k) ?? 0;
  const steps = [
    { label: "Net satış", value: g("netSales"), total: true },
    { label: "SMM", value: g("cogs") },
    { label: "Platform + ödeme", value: g("platformFee") + g("paymentFee") + g("membership") },
    { label: "Lojistik", value: g("logistics") },
    { label: "Sabit gider", value: g("fixedOpex") },
    { label: "FAVÖK", value: g("ebitda"), total: true },
    { label: "Amortisman + vergi", value: g("depreciation") + g("tax") },
    { label: "Net kâr", value: g("netProfit"), total: true },
  ];
  const max = Math.max(1, g("netSales"));
  let run = 0;
  return (
    <div className="waterfall" role="img" aria-label="Net satıştan net kâra şelale grafiği">
      {steps.map((s) => {
        let from: number;
        let to: number;
        if (s.total) {
          from = 0;
          to = s.value;
          run = s.value;
        } else {
          from = run + s.value;
          to = run;
          run = from;
        }
        const lo = Math.max(0, Math.min(from, to));
        const hi = Math.max(from, to);
        return (
          <div key={s.label} className="wf-col" title={`${s.label}: ${signed(s.value)}`}>
            <div className="wf-track">
              <div
                className={`wf-bar ${s.total ? (s.value < 0 ? "neg-total" : "total") : "neg"}`}
                style={{ bottom: `${(lo / max) * 100}%`, height: `${Math.max(1, ((hi - lo) / max) * 100)}%` }}
              />
            </div>
            <span className="wf-label">{s.label}</span>
          </div>
        );
      })}
    </div>
  );
}

function TaxAssistant({ p }: { p: Pnl }) {
  const t = p.tax;
  const better = t.ltd.annual < t.sahis.annual ? "LTD" : "SAHIS";
  const saving = Math.abs(t.sahis.annual - t.ltd.annual);
  const deductibleTotal = t.deductible.reduce((s, d) => s + d.amount, 0);
  return (
    <div className="card stack">
      <div className="row-between">
        <h3 style={{ margin: 0 }}>Vergi asistanı</h3>
        <span className="badge">Tahmini · {t.year} tarifesi</span>
      </div>
      <p className="muted" style={{ margin: 0 }}>
        Dönem kârı yıllığa çevrildiğinde <strong className="num">{tl(t.annualProfit)}</strong>. Şahıs işletmesi olarak kazancın{" "}
        <strong>{fmtBps(t.marginalRateBps)}</strong> dilimine giriyor.
      </p>
      <div className="tax-compare">
        <div className={`tax-opt ${t.type === "SAHIS" ? "current" : ""}`}>
          <span className="eyebrow">Şahıs · gelir vergisi</span>
          <strong className="num">{tl(t.sahis.annual)}</strong>
          <span className="subtle">yıllık · ort. {t.annualProfit > 0 ? fmtBps(Math.round((t.sahis.annual / t.annualProfit) * 10_000)) : "%0"}</span>
        </div>
        <div className={`tax-opt ${t.type === "LTD" ? "current" : ""}`}>
          <span className="eyebrow">Ltd. · kurumlar vergisi</span>
          <strong className="num">{tl(t.ltd.annual)}</strong>
          <span className="subtle">yıllık · {fmtBps(t.ltd.rateBps)} sabit</span>
        </div>
      </div>
      <div className={`alert ${better === t.type ? "alert-ok" : "alert-info"}`} style={{ margin: 0 }}>
        {better === t.type ? (
          <>Mevcut yapın bu kâr seviyesinde avantajlı.</>
        ) : better === "LTD" ? (
          <>
            Bu kâr seviyesinde şirketleşmek yılda yaklaşık <strong className="num">{tl(saving)}</strong> daha az vergi demek (kâr dağıtılırsa ortağa {fmtBps(t.ltd.dividendWithholdingBps)} stopaj ayrıca).
          </>
        ) : (
          <>Bu kâr seviyesinde şahıs işletmesi daha az vergi öder.</>
        )}{" "}
        Şirketleşme eşiği yıllık yaklaşık <strong className="num">{tl(t.breakEvenAnnual)}</strong> kâr.
      </div>
      <div className="breakdown">
        <span className="muted">Gider yazılabilen (dönem)</span>
        <span className="num">{tl(deductibleTotal)}</span>
        {t.deductible.map((d) => (
          <FragmentRow key={d.label} label={d.label} amount={d.amount} />
        ))}
        <span className="muted">Platformun kestiği %1 stopaj</span>
        <span className="num">{tl(t.stopajWithheld)}</span>
        <span className="muted">Ödenecek KDV (tahmini)</span>
        <span className="num">{signed(p.vat.payable)}</span>
      </div>
      <ul className="tax-tips">
        <li>
          <strong>Dilim korkusu:</strong> artan oran yalnızca dilimi aşan kısma uygulanır; ilk liralar düşük oranda kalır. Faturalı her gider (alış, kargo, ambalaj,
          Al Götür faturaları) matrahı düşürür.
        </li>
        <li>
          <strong>%1 stopaj kayıp değil:</strong> yıl sonunda gelir/kurumlar vergisinden mahsup edilir.
        </li>
        <li>
          <strong>Faturalı satış B2B’de satış getirir:</strong> alıcı işletme KDV’sini yalnızca faturayla indirebilir; faturalı tedarikçi alıcı için %10–20 daha ucuz demek.
        </li>
      </ul>
      <p className="subtle" style={{ margin: 0 }}>
        Bilgilendirme amaçlıdır; beyanname yerine geçmez. Kesin hesap için mali müşavirinize danışın.
      </p>
    </div>
  );
}

function FragmentRow({ label, amount }: { label: string; amount: number }) {
  return (
    <>
      <span className="subtle" style={{ paddingLeft: 12 }}>
        {label}
      </span>
      <span className="num subtle">{tl(amount)}</span>
    </>
  );
}

function Assumptions({ settings, onSaved }: { settings: Settings; onSaved: () => void }) {
  const [f, setF] = useState(settings);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => setF(settings), [settings]);
  const tlField = (k: "monthlyOpex" | "monthlyDepreciation", label: string, hint: string) => (
    <label className="field">
      <span>{label}</span>
      <input type="number" min={0} step={100} value={Math.round(f[k] / 100)} onChange={(e) => setF({ ...f, [k]: Math.max(0, Number(e.target.value)) * 100 })} />
      <small className="subtle">{hint}</small>
    </label>
  );
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api("/seller/finance-settings", { method: "POST", body: f });
      setMsg("Kaydedildi");
      onSaved();
    } catch (e) {
      setMsg(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card stack">
      <h3 style={{ margin: 0 }}>Varsayımlar</h3>
      <p className="subtle" style={{ margin: 0 }}>
        Al Götür satış, komisyon ve hakedişi bilir. Bu kanala düşen sabit giderlerini sen gir; tablo anında güncellenir.
      </p>
      {tlField("monthlyOpex", "Aylık sabit gider (₺)", "Kira, personel, enerji: bu kanalın payı")}
      <label className="field">
        <span>Kargo ve ambalaj (net satışın %)</span>
        <input type="number" min={0} max={50} step={0.5} value={f.logisticsBps / 100} onChange={(e) => setF({ ...f, logisticsBps: Math.round(Number(e.target.value) * 100) })} />
      </label>
      {tlField("monthlyDepreciation", "Aylık amortisman (₺)", "Makine, araç, demirbaş")}
      <div className="field">
        <span>Vergi yapısı</span>
        <div className="chips">
          <button className={`chip ${f.taxType === "SAHIS" ? "active" : ""}`} onClick={() => setF({ ...f, taxType: "SAHIS" })}>
            Şahıs işletmesi
          </button>
          <button className={`chip ${f.taxType === "LTD" ? "active" : ""}`} onClick={() => setF({ ...f, taxType: "LTD" })}>
            Ltd. / A.Ş.
          </button>
        </div>
      </div>
      <div className="row" style={{ gap: 10 }}>
        <button className="btn btn-primary" disabled={busy} onClick={save}>
          Kaydet ve yeniden hesapla
        </button>
        {msg && <span className="subtle">{msg}</span>}
      </div>
    </div>
  );
}

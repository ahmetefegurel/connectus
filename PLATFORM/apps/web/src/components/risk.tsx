"use client";

/**
 * Sipariş risk skoru ekranı: bir siparişin iade/itirazla ya da gecikmeyle bitme olasılığı, nedenleri ve riski azaltacak adımlar.
 * Veri API'deki açıklanabilir modelden gelir (/risk/siparis, /conversations/:id/risk, /risk/dogrulama).
 */
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export type RiskLevel = "dusuk" | "orta" | "yuksek";
export interface RiskFactor {
  head: "iade" | "gecikme";
  headLabel: string;
  feature: string;
  title: string;
  text: string;
  contribution: number;
}
export interface RiskResult {
  probability: number;
  iade: number;
  gecikme: number;
  level: RiskLevel;
  levelLabel: string;
  baseRate: number;
  up: RiskFactor[];
  down: RiskFactor[];
  actions: string[];
  disclosure?: string;
}

const BADGE: Record<RiskLevel, string> = { yuksek: "badge-danger", orta: "badge-warn", dusuk: "badge-ok" };
const pct = (x: number) => `%${Math.round(x * 100)}`;

function Meter({ label, value }: { label: string; value: number }) {
  return (
    <div className="risk-meter" title={`${label} olasılığı ${pct(value)}`}>
      <span className="risk-meter-label">{label}</span>
      <span className="risk-meter-track">
        <span className="risk-meter-fill" style={{ width: `${Math.min(100, Math.round(value * 100))}%` }} />
      </span>
      <span className="num">{pct(value)}</span>
    </div>
  );
}

/** Risk kartı: seviye, olasılık, iki risk türü, artıran/azaltan nedenler ve öneriler */
export function RiskView({ d, title = "Sipariş riski", note }: { d: RiskResult; title?: string; note?: string }) {
  const ratio = d.baseRate > 0 ? d.probability / d.baseRate : 1;
  return (
    <div className={`risk-box ${d.level}`}>
      <div className="row-between">
        <span className="eyebrow">{title}</span>
        <span className={`badge ${BADGE[d.level]}`}>{d.levelLabel} risk</span>
      </div>
      <div className="risk-main">
        <span className="num risk-pct">{pct(d.probability)}</span>
        <span className="subtle">
          sorun çıkma olasılığı (iade/itiraz ya da gecikme). Platform ortalaması {pct(d.baseRate)}
          {ratio >= 1.15 ? `, bunun ${ratio.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} katı` : ratio <= 0.85 ? ", bundan düşük" : ", ona yakın"}.
        </span>
      </div>
      <div className="risk-meters">
        <Meter label="İade/itiraz" value={d.iade} />
        <Meter label="Gecikme" value={d.gecikme} />
      </div>
      {d.up.length > 0 && (
        <>
          <div className="eyebrow risk-sub">Riski artıran</div>
          <ul className="mt-risks">
            {d.up.map((f) => (
              <li key={f.feature} className={d.level === "dusuk" ? "" : d.level}>
                <span className="mt-dot" /> <span>{f.text}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      {d.down.length > 0 && (
        <>
          <div className="eyebrow risk-sub">Riski azaltan</div>
          <ul className="mt-reasons">
            {d.down.map((f) => (
              <li key={f.feature}>
                <span className="mt-ok">✓</span> {f.text}
              </li>
            ))}
          </ul>
        </>
      )}
      {d.actions.length > 0 && (
        <>
          <div className="eyebrow risk-sub">Riski azaltmak için</div>
          <ul className="mt-tips">
            {d.actions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </>
      )}
      {note && <p className="subtle risk-note">{note}</p>}
      {d.disclosure && <p className="subtle risk-note">{d.disclosure}</p>}
    </div>
  );
}

interface MethodResult {
  method: string;
  auc: number;
  brier: number;
  skill: number;
  top20Capture: number;
}
interface RiskValidation {
  trainOrders: number;
  testOrders: number;
  split: string;
  targets: { target: string; label: string; events: number; eventRate: number; methods: MethodResult[] }[];
  highBand: { orders: number; problemRate: number; overallRate: number };
  note: string;
}

/** Şeffaflık: eski siparişlerle eğitilen model yeni siparişlerde ne kadar isabetli, karne ve ortalamayla karşılaştırmalı */
export function RiskValidationPanel() {
  const [v, setV] = useState<RiskValidation | null>(null);
  useEffect(() => {
    api<RiskValidation>("/risk/dogrulama").then(setV).catch(() => null);
  }, []);
  if (!v) return null;
  const pick = (ms: MethodResult[], name: RegExp) => ms.find((m) => name.test(m.method));
  return (
    <div className="card card-flat mt-eval">
      <div className="eyebrow">
        Risk skoru nasıl ölçüldü · {v.trainOrders.toLocaleString("tr-TR")} eski siparişle eğitildi, yeni {v.testOrders.toLocaleString("tr-TR")} siparişte denendi
      </div>
      <table className="mt-eval-table">
        <thead>
          <tr>
            <th />
            <th title="Rastgele bir sorunlu siparişe sorunsuz olandan yüksek skor verme şansı; %50 = yazı tura">Model</th>
            <th title="Satıcı karnesindeki tek oran">Karne</th>
          </tr>
        </thead>
        <tbody>
          {v.targets.map((t) => {
            const model = pick(t.methods, /\+ sohbet$/);
            const karne = pick(t.methods, /^Karne/);
            if (!model || !karne) return null;
            return (
              <tr key={t.target}>
                <td>
                  {t.label} <span className="subtle">({pct(t.eventRate)})</span>
                </td>
                <td className={`num ${model.auc > karne.auc + 0.005 ? "win" : ""}`}>{pct(model.auc)}</td>
                <td className="num">{pct(karne.auc)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="subtle" style={{ marginTop: 8 }}>
        Tablodaki sayı ayırt etme gücü: sorunlu bir siparişe sorunsuz olandan yüksek skor verme şansı (%50 yazı tura demek). &quot;Yüksek risk&quot; denen {v.highBand.orders} yeni siparişte sorun oranı {pct(v.highBand.problemRate)} oldu; tüm yeni siparişlerde{" "}
        {pct(v.highBand.overallRate)}.
      </p>
      <p className="subtle">{v.note}</p>
    </div>
  );
}

export interface RiskInput {
  adet: string;
  /** TL, kullanıcının yazdığı gibi ("12,50") */
  fiyat: string;
  termin: string;
}
export const toKurus = (tl: string) => {
  const n = Number(tl.replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};
export const toInt = (s: string) => {
  const n = Number(s.replace(/\./g, ""));
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** Adet, birim fiyat ve termin girişi; skor bunlarla yeniden hesaplanır */
export function RiskInputs({ value, onChange, onSubmit, busy, withPrice = true }: { value: RiskInput; onChange: (v: RiskInput) => void; onSubmit: () => void; busy?: boolean; withPrice?: boolean }) {
  return (
    <form
      className="risk-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <label>
        Adet
        <input inputMode="numeric" value={value.adet} onChange={(e) => onChange({ ...value, adet: e.target.value })} placeholder="örn. 2000" />
      </label>
      {withPrice && (
        <label>
          Birim fiyat (TL)
          <input inputMode="decimal" value={value.fiyat} onChange={(e) => onChange({ ...value, fiyat: e.target.value })} placeholder="örn. 9,50" />
        </label>
      )}
      <label>
        Termin (gün)
        <input inputMode="numeric" value={value.termin} onChange={(e) => onChange({ ...value, termin: e.target.value })} placeholder="yazılmadı" />
      </label>
      <button className="btn btn-sm" disabled={busy || !toInt(value.adet)}>
        {busy ? "Hesaplanıyor…" : "Yeniden hesapla"}
      </button>
    </form>
  );
}

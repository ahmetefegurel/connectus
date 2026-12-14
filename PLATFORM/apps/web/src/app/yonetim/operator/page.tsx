"use client";

import { useCallback, useEffect, useState } from "react";
import { fmtDateTime, OpsHeader, useOps } from "@/components/ops/shell";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

type LineLevel = "temiz" | "dikkat" | "yuksek" | "bilinmiyor";
interface LineRow {
  userId: string;
  fullName: string;
  org: string;
  orgType: "BUYER" | "SELLER";
  orgStatus: "PENDING" | "VERIFIED" | "REJECTED";
  line: { masked: string | null; level: LineLevel; text: string; restrictions: string[]; cause?: "sim" | "yonlendirme"; forwarding?: boolean | null };
  holder: { result: "true" | "false" | "not_available" | "telefon_yok" | "kapsam_disi"; score: number | null; text: string } | null;
}
interface Overview {
  operator: string;
  policy: { holdHours: number; watchDays: number };
  withoutPhone: number;
  summary: { lines: number; yuksek: number; dikkat: number; holderMismatch: number; forwarding: number };
  rows: LineRow[];
  holds: { id: string; at: string; org: string; person: string | null; action: string; hoursSinceSwap: number | null; cause: "sim" | "yonlendirme" }[];
  canSimulate: boolean;
}

const LEVEL: Record<LineLevel, { label: string; tone: string }> = {
  yuksek: { label: "SIM yeni değişti", tone: "badge-danger" },
  dikkat: { label: "Takipte", tone: "badge-warn" },
  temiz: { label: "Temiz", tone: "badge-ok" },
  bilinmiyor: { label: "Sinyal yok", tone: "" },
};

export default function OperatorSignalsPage() {
  const { refresh } = useOps();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    api<Overview>("/admin/operator").then(setData).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  async function simulate(userId: string, change: { swapped?: boolean; forwarding?: boolean }) {
    setBusy(userId);
    setError(null);
    try {
      await api("/admin/operator/simule", { method: "POST", body: { userId, ...change } });
      load();
      refresh();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack-lg">
      <OpsHeader
        title="Operatör sinyalleri"
        lead="Hesaba bağlı telefon hattından gelen güvenlik sinyalleri: SIM değişikliği ve arama yönlendirme (hesap ele geçirme belirtileri) ve hattın kimin adına kayıtlı olduğu. Veri operatörün Open Gateway (CAMARA) servislerinden gelir: numara ve yetkili adı operatöre sorulur, operatör yalnızca eşleşip eşleşmediğini söyler, hat sahibinin bilgisini vermez."
      />
      <ErrorBox error={error} />

      <div className="op-how">
        <div className="op-how-item">
          <strong>IBAN değişikliği</strong>
          <span>Satıcının hattında son {data?.policy.holdHours ?? 72} saatte SIM değiştiyse yeni IBAN kaydedilmez. Ödemeler eski hesaba gitmeye devam eder.</span>
        </div>
        <div className="op-how-item">
          <strong>Vadeli alım</strong>
          <span>Alıcının hattında SIM yeni değiştiyse vadeli alım kapanır, sipariş peşin ödenebilir. {data?.policy.watchDays ?? 30} güne kadar limit yarıya iner.</span>
        </div>
        <div className="op-how-item">
          <strong>Arama yönlendirme</strong>
          <span>Hatta koşulsuz yönlendirme açıksa doğrulama araması başka numaraya gidebilir: IBAN değişikliği ve vadeli alım durur, kullanıcı yönlendirmeyi kapatınca hemen açılır.</span>
        </div>
        <div className="op-how-item">
          <strong>Satıcı doğrulama</strong>
          <span>Yetkilinin adı hat sahibiyle eşleşmiyorsa dosyada uyarı çıkar ve görüşmede sorulur. Tek başına reddettirmez.</span>
        </div>
      </div>

      {!data && !error && <div className="card empty">Yükleniyor…</div>}

      {data && (
        <>
          <p className="subtle" style={{ margin: 0 }}>
            {data.summary.lines} hat sorgulandı: <strong>{data.summary.yuksek}</strong> hatta SIM son {data.policy.holdHours} saatte değişti,{" "}
            <strong>{data.summary.dikkat}</strong> hat takipte, <strong>{data.summary.forwarding}</strong> hatta arama yönlendirme açık, <strong>{data.summary.holderMismatch}</strong> satıcı hattı başka biri adına.
            {data.withoutPhone > 0 && ` ${data.withoutPhone} kullanıcının telefonu yok.`}
          </p>
          <div className="op-lines">
            {data.rows.map((r) => (
              <article key={r.userId} className={`card op-line lvl-${r.line.level}`}>
                <div className="op-line-top">
                  <div className="op-line-who">
                    <strong>{r.org}</strong>
                    <span className="subtle">
                      {r.fullName} · {r.orgType === "SELLER" ? (r.orgStatus === "PENDING" ? "satıcı, onay bekliyor" : "satıcı") : "alıcı"}
                      {r.line.masked && <span className="mono"> · {r.line.masked}</span>}
                    </span>
                  </div>
                  <span className={`badge ${LEVEL[r.line.level].tone}`}>{r.line.cause === "yonlendirme" ? "Yönlendirme açık" : LEVEL[r.line.level].label}</span>
                </div>
                <span>{r.line.text}</span>
                {r.line.restrictions.length > 0 && <span className="op-line-hold">Şu an kapalı: {r.line.restrictions.join(", ")}</span>}
                {r.holder && r.holder.result !== "telefon_yok" && (
                  <span className={r.holder.result === "false" ? "op-line-warn" : "subtle"}>
                    {r.holder.result === "true" ? "Hat bu kişi adına kayıtlı" : r.holder.text.replace(`${r.fullName}: `, "Hat sahibi: ")}
                  </span>
                )}
                {data.canSimulate && (
                  <div className="op-line-actions">
                    {r.line.level === "yuksek" && r.line.cause !== "yonlendirme" ? (
                      <button className="btn btn-ghost btn-sm" disabled={busy === r.userId} onClick={() => simulate(r.userId, { swapped: false })}>
                        Demo: SIM değişikliğini geri al
                      </button>
                    ) : (
                      <button className="btn btn-ghost btn-sm" disabled={busy === r.userId} onClick={() => simulate(r.userId, { swapped: true })}>
                        Demo: SIM değişti say
                      </button>
                    )}
                    <button className="btn btn-ghost btn-sm" disabled={busy === r.userId} onClick={() => simulate(r.userId, { forwarding: !r.line.forwarding })}>
                      {r.line.forwarding ? "Demo: yönlendirmeyi kapat" : "Demo: arama yönlendir"}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>

          <section className="stack">
            <h2 style={{ margin: 0 }}>Sinyalle durdurulan işlemler</h2>
            {data.holds.length === 0 ? (
              <div className="card empty">Henüz durdurulan işlem yok. SIM&apos;i yeni değişen bir hesap IBAN değiştirmeye çalışırsa burada görünür.</div>
            ) : (
              <ul className="ops-log card">
                {data.holds.map((h) => (
                  <li key={h.id}>
                    <span>
                      <strong>{h.action}</strong> · {h.org}
                      {h.person && <span className="subtle"> · {h.person}</span>}
                      {h.cause === "yonlendirme" ? (
                        <span className="subtle"> · arama yönlendirme açıktı</span>
                      ) : (
                        h.hoursSinceSwap != null && <span className="subtle"> · SIM {h.hoursSinceSwap} saat önce değişmişti</span>
                      )}
                    </span>
                    <span className="subtle ops-log-meta">{fmtDateTime(h.at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <p className="subtle" style={{ margin: 0 }}>
            {data.operator === "mock"
              ? "Demo modu: operatör ağ geçidi bağlı değil, hat durumları örnek veriden gelir. OPERATOR_API_BASE tanımlanınca gerçek SIM Swap, Call Forwarding Signal, KYC Match, KYC Tenure ve Number Verification sorguları yapılır."
              : `Kaynak: ${data.operator} ağ geçidi.`}{" "}
            Alıcıların hat süresi, hat türü ve numara doğrulaması burada gösterilmez: bunlar yalnızca açık rızayla, vadeli alım limiti için kullanılır.
            Sinyal alınamayan hatta hiçbir işlem durdurulmaz.
          </p>
        </>
      )}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { cert, RuleList } from "@/components/connectus";
import { fmtDay, OpsHeader } from "@/components/ops/shell";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface FraudDoc {
  id: string;
  orgId: string;
  orgName: string;
  docType: string;
  fileName: string;
  documentNo: string | null;
  issuer: string | null;
  validUntil: string | null;
  verdict: string;
  source: string;
  createdAt: string;
  fraud: { level: "supheli" | "yuksek"; summary: string; rules: { key: string; label: string; status: string; detail: string }[] };
  sharedWith: string[];
}

export default function DocFraud() {
  const [data, setData] = useState<{ total: number; flagged: FraudDoc[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ total: number; flagged: FraudDoc[] }>("/admin/doc-fraud")
      .then(setData)
      .catch((e) => setError(errMsg(e)));
  }, []);
  const high = data?.flagged.filter((d) => d.fraud.level === "yuksek").length ?? 0;

  return (
    <div className="stack-lg">
      <OpsHeader
        title="Belge sahteciliği"
        lead={
          data
            ? `${data.total} belgeden ${data.flagged.length} tanesi işaretli, ${high} tanesi yüksek şüpheli. Yüksek şüpheli belgesi olan satıcı onaylanamaz ve belge güven skoruna sayılmaz.`
            : "Satıcıların yüklediği belgelerde sahtecilik işaretleri."
        }
      />
      <ErrorBox error={error} />
      {!data && !error && <div className="card empty">Yükleniyor…</div>}
      {data && data.flagged.length === 0 && <div className="card empty">İşaretli belge yok.</div>}
      {data?.flagged.map((d) => (
        <details key={d.id} className="card ops-fraud" open={d.fraud.level === "yuksek"}>
          <summary className="row-between">
            <span>
              <strong>{d.orgName}</strong>
              <span className="subtle" style={{ display: "block" }}>
                {cert(d.docType)} · {d.fileName} · yüklendi {fmtDay(d.createdAt)}
              </span>
            </span>
            <span className={`badge ${d.fraud.level === "yuksek" ? "badge-danger" : "badge-warn"}`}>
              {d.fraud.level === "yuksek" ? "Sahtecilik şüphesi" : "İncelenmeli"}
            </span>
          </summary>
          <p style={{ margin: "12px 0 0" }}>{d.fraud.summary}</p>
          <div className="breakdown" style={{ marginTop: 10 }}>
            <span className="subtle">Belge no</span>
            <span className="mono">{d.documentNo ?? "—"}</span>
            <span className="subtle">Düzenleyen</span>
            <span>{d.issuer ?? "—"}</span>
            <span className="subtle">Geçerlilik</span>
            <span>{d.validUntil ?? "—"}</span>
            <span className="subtle">Profille tutarlılık</span>
            <span>{d.verdict === "tutarli" ? "Tutarlı" : d.verdict === "tutarsiz" ? "Tutarsız" : "İncelenmeli"}</span>
            {d.sharedWith.length > 0 && (
              <>
                <span className="subtle">Aynı belge şurada da</span>
                <span>{d.sharedWith.join(", ")}</span>
              </>
            )}
          </div>
          <RuleList rules={d.fraud.rules.filter((r) => r.status !== "uygulanmaz")} />
          <div className="row-between" style={{ marginTop: 10 }}>
            {d.source === "demo" ? <span className="subtle">Kurgusal demo kaydı.</span> : <span />}
            <Link href={`/yonetim/saticilar?id=${d.orgId}`} className="link-btn">
              Satıcı dosyasını aç →
            </Link>
          </div>
        </details>
      ))}
      {data && data.flagged.length > 0 && (
        <p className="subtle" style={{ margin: 0 }}>
          Kontroller: aynı dosya ya da belge numarası başka firmada var mı, düzenleyen kuruluş tanınıyor mu, geçerlilik süresi olağan mı, dosyada
          düzenleme programı izi var mı.
        </p>
      )}
    </div>
  );
}

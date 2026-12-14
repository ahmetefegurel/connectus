"use client";

import { useEffect, useState } from "react";
import { agoText, fmtDateTime, OpsHeader } from "@/components/ops/shell";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface LeakConv {
  conversationId: string;
  buyer: string;
  seller: string;
  lastAt: string;
  count: number;
  senders: ("satici" | "alici")[];
  messages: { id: string; body: string; rawBody: string; findings: string[]; createdAt: string; from: "satici" | "alici" }[];
}

const FINDING_LABELS: Record<string, string> = {
  PHONE: "Telefon",
  IBAN: "IBAN",
  EMAIL: "E-posta",
  URL: "Bağlantı",
  OFF_PLATFORM_KEYWORD: "Platform dışı ifade",
  AI_OFF_PLATFORM_INTENT: "AI: platform dışı niyet",
};

/** İki taraf da platform dışına çıkmaya çalışıyorsa ya da 3+ işaret varsa öne al */
const severity = (c: LeakConv) => (c.senders.length > 1 || c.count >= 3 ? 2 : c.messages.some((m) => m.findings.includes("IBAN")) ? 1 : 0);

export default function Leakage() {
  const [rows, setRows] = useState<LeakConv[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    api<LeakConv[]>("/admin/leakage")
      .then((r) => setRows([...r].sort((a, b) => severity(b) - severity(a) || +new Date(b.lastAt) - +new Date(a.lastAt))))
      .catch((e) => setError(errMsg(e)));
  }, []);

  return (
    <div className="stack-lg">
      <OpsHeader
        title="Kaçak uyarıları"
        lead="Telefon, IBAN ya da 'WhatsApp'tan konuşalım' gibi platform dışına çıkma girişimleri. Mesajlar karşı tarafa maskelenmiş gider; burada orijinali de görünür."
      />
      <ErrorBox error={error} />
      {!rows && !error && <div className="card empty">Yükleniyor…</div>}
      {rows && rows.length === 0 && <div className="card empty">İşaretlenmiş konuşma yok.</div>}
      {rows?.map((c) => {
        const sev = severity(c);
        const isOpen = open === c.conversationId;
        const kinds = [...new Set(c.messages.flatMap((m) => m.findings))];
        return (
          <article key={c.conversationId} className={`card ops-leak${sev === 2 ? " hot" : ""}`}>
            <button className="ops-leak-head" onClick={() => setOpen(isOpen ? null : c.conversationId)} aria-expanded={isOpen}>
              <span>
                <strong>{c.seller}</strong> ile <strong>{c.buyer}</strong>
                <span className="subtle" style={{ display: "block" }}>
                  {c.count} işaretli mesaj · son {agoText(c.lastAt)} ·{" "}
                  {c.senders.length > 1 ? "iki taraf da" : c.senders[0] === "satici" ? "satıcı tarafı" : "alıcı tarafı"}
                </span>
              </span>
              <span className="row" style={{ gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                {sev === 2 && <span className="badge badge-danger">Öncelikli</span>}
                {kinds.map((f) => (
                  <span key={f} className={`badge ${f.startsWith("AI_") ? "badge-brand" : "badge-warn"}`}>
                    {FINDING_LABELS[f] ?? f}
                  </span>
                ))}
              </span>
            </button>
            {isOpen && (
              <ul className="ops-leak-msgs">
                {c.messages.map((m) => (
                  <li key={m.id} className={m.from}>
                    <div className="subtle">
                      {m.from === "satici" ? c.seller : c.buyer} · {fmtDateTime(m.createdAt)}
                    </div>
                    <div>{m.rawBody}</div>
                    {m.rawBody !== m.body && <div className="subtle">Karşı tarafa giden: {m.body}</div>}
                  </li>
                ))}
              </ul>
            )}
          </article>
        );
      })}
      {rows && rows.length > 0 && (
        <p className="subtle" style={{ margin: 0 }}>
          İki tarafın da platform dışına çıkmaya çalıştığı ya da üç ve daha fazla işaret olan konuşmalar üstte. Satıcıyı aramak ya da uyarmak operasyon ekibinin kararı; panel kendiliğinden işlem yapmaz.
        </p>
      )}
    </div>
  );
}

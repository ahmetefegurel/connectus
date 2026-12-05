"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/store";

/**
 * Şeffaflık paneli: modelin her çağrısı (amaç, cevap veren model, süre, token, maliyet, girdi/çıktı).
 * Muse Glimmer önce dener; düşerse Claude yedeği, model yoksa kural yedeği çalışır. Hepsi burada görünür.
 */
interface Run {
  id: string;
  feature: string;
  model: string;
  provider: string | null;
  durationMs: number;
  ok: boolean;
  toolCalls: number;
  error: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  fallback: boolean;
  source: string;
  input: string | null;
  output: string | null;
  createdAt: string;
}
interface Totals {
  count: number;
  ok: number;
  costUsd: number;
  avgMs: number | null;
  museCalls: number;
  fallbackCalls: number;
  ruleCalls: number;
}

export const AI_FEATURE: Record<string, string> = {
  LISTING_DRAFT: "Fotoğraftan ilan",
  SOURCING_AGENT: "Tedarik ajanı",
  REPLY_SUGGEST: "Mesaj cevabı",
  LEAKAGE_CLASSIFY: "Platform dışı mesaj kontrolü",
  CATALOG_IMPORT: "Katalog aktarma",
  CATALOG_CATEGORIZE: "Katalog kategorileme",
  RFQ_PARSE: "Talebi ayrıştırma",
  HS_SUGGEST: "HS kodu seçimi",
  MATCH_EXPLAIN: "Eşleşme gerekçesi",
  PROFILE_DISCOVERY: "Profil asistanı",
  DOC_CHECK: "Belge okuma",
  SUPPLIER_COMPARE: "Tedarikçi karşılaştırma",
  SUPPLIER_VET: "Tedarikçi denetimi",
  NEGOTIATE: "Pazarlık önerisi",
  OFFER_SUGGEST: "Teklif fiyat önerisi",
  PRODUCER_ASSIST: "Üretici asistanı",
};

function who(r: Run) {
  if (r.source === "kural") return { label: "Kural yedeği", tone: "" };
  if (r.source === "mock") return { label: "Test modu", tone: "badge-warn" };
  const text = `${r.provider ?? ""} ${r.model}`.toLowerCase();
  if (r.fallback) return { label: text.includes("claude") ? "Claude (yedek)" : "Yedek model", tone: "badge-warn" };
  if (text.includes("muse")) return { label: "Muse Glimmer", tone: "badge-brand" };
  if (text.includes("claude")) return { label: "Claude", tone: "badge-info" };
  return { label: r.provider ?? r.model, tone: "badge-info" };
}

export function AiPanel() {
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  const [runs, setRuns] = useState<Run[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [fresh, setFresh] = useState(0);
  const lastSeen = useRef<string | null>(null);

  useEffect(() => {
    if (!me) return;
    let stop = false;
    const poll = () => {
      if (document.hidden) return;
      api<{ runs: Run[]; totals: Totals }>("/ai/runs")
        .then((j) => {
          if (stop) return;
          setRuns(j.runs);
          setTotals(j.totals);
          const newest = j.runs[0]?.createdAt ?? null;
          if (lastSeen.current === null) lastSeen.current = newest ?? "";
          else if (!open) setFresh(j.runs.filter((r) => r.createdAt > (lastSeen.current ?? "")).length);
          if (open) lastSeen.current = newest ?? lastSeen.current;
        })
        .catch(() => {
          /* panel ekranı asla bozmaz */
        });
    };
    poll();
    const t = setInterval(poll, open ? 3000 : 15000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [me, open]);

  if (!me) return null;

  return (
    <>
      <button
        type="button"
        className="btn btn-ghost btn-sm ai-panel-btn"
        title="Modelin her çağrısı: amaç, model, süre, maliyet"
        onClick={() => {
          setOpen(true);
          setFresh(0);
          lastSeen.current = runs[0]?.createdAt ?? lastSeen.current;
        }}
      >
        <span className={`status-dot${fresh ? " pulse" : ""}`} /> AI paneli{fresh > 0 ? ` · ${fresh}` : ""}
      </button>
      {open && (
        <div className="aip-backdrop" role="dialog" aria-modal="true" aria-label="AI şeffaflık paneli" onClick={() => setOpen(false)}>
          <aside className="aip" onClick={(e) => e.stopPropagation()}>
            <header className="aip-head">
              <div className="row-between">
                <div>
                  <div className="eyebrow">Şeffaflık</div>
                  <h2 style={{ margin: "4px 0 2px" }}>
                    AI <span className="serif">paneli</span>
                  </h2>
                  <p className="subtle" style={{ margin: 0 }}>
                    Önce Muse Glimmer dener; düşerse Claude yedeği, model yoksa kural yedeği çalışır. Kararlar (fiyat, eleme, skor) her zaman koddadır.
                  </p>
                </div>
                <button className="ob-close" onClick={() => setOpen(false)} aria-label="Kapat">
                  ×
                </button>
              </div>
              {totals && (
                <div className="aip-stats">
                  <Stat k="Çağrı" v={String(totals.count)} />
                  <Stat k="Muse" v={String(totals.museCalls)} />
                  <Stat k="Yedek / kural" v={`${totals.fallbackCalls} / ${totals.ruleCalls}`} />
                  <Stat k="Ort. süre" v={totals.avgMs !== null ? `${(totals.avgMs / 1000).toFixed(1)} sn` : "—"} />
                  <Stat k="Maliyet" v={`$${totals.costUsd.toFixed(4)}`} />
                </div>
              )}
              <div className="subtle" style={{ fontSize: 12 }}>Son 6 saat · bu hesabın çağrıları</div>
            </header>
            <ol className="aip-list">
              {runs.length === 0 && <li className="empty">Henüz çağrı yok. Bir talep yazın ya da ajana sorun.</li>}
              {runs.map((r) => (
                <RunRow key={r.id} r={r} />
              ))}
            </ol>
          </aside>
        </div>
      )}
    </>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div className="aip-stat">
      <strong className="num">{v}</strong>
      <span>{k}</span>
    </div>
  );
}

function RunRow({ r }: { r: Run }) {
  const w = who(r);
  const time = new Date(r.createdAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return (
    <li>
      <details>
        <summary>
          <div className="row-between" style={{ gap: 8 }}>
            <span className="row" style={{ gap: 8, minWidth: 0 }}>
              <span className={`badge ${w.tone}`}>{w.label}</span>
              <strong style={{ fontSize: 13.5 }}>{AI_FEATURE[r.feature] ?? r.feature}</strong>
            </span>
            <span className="subtle num" style={{ fontSize: 12 }}>{time}</span>
          </div>
          <div className="subtle num" style={{ fontSize: 12, marginTop: 4 }}>
            {r.ok ? "✓" : "✗"} {r.durationMs} ms
            {r.toolCalls ? ` · ${r.toolCalls} araç` : ""}
            {r.tokensIn !== null ? ` · ${r.tokensIn}→${r.tokensOut ?? 0} token` : ""}
            {r.costUsd !== null ? ` · $${r.costUsd.toFixed(5)}` : ""}
            {r.source === "model" ? ` · ${r.model}` : ""}
          </div>
          {r.error && <div className="aip-err">{r.source === "kural" ? `Model kullanılamadı: ${r.error}` : r.error}</div>}
        </summary>
        {r.input && <Block title="Girdi" body={r.input} />}
        {r.output && <Block title="Çıktı" body={r.output} />}
      </details>
    </li>
  );
}

function Block({ title, body }: { title: string; body: string }) {
  let pretty = body;
  try {
    pretty = JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    /* düz metin */
  }
  return (
    <div style={{ marginTop: 8 }}>
      <div className="eyebrow">{title}</div>
      <pre className="aip-pre">{pretty}</pre>
    </div>
  );
}

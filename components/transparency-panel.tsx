"use client";

// Şeffaflık paneli: her ekranda sağ altta; açılınca modelin her çağrısını (amaç, model, tool çağrıları,
// dönen JSON, süre, maliyet) canlı gösterir. Veri: /api/llm-calls (llm_calls tablosu).
import { useEffect, useRef, useState } from "react";

type Call = {
  id: number;
  at: string;
  task: string;
  model: string;
  fallbackUsed: boolean;
  promptVersion: string | null;
  ok: boolean;
  error: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number | null;
  costUsd: number | null;
  input: string | null;
  output: string | null;
  toolCalls: string | null;
};
type Totals = { count: number; ok: number; costUsd: number; avgLatencyMs: number | null; museCalls: number };

const TASK: Record<string, string> = {
  rfq: "Talep ayrıştırma",
  hs: "HS kodu seçimi",
  explain: "Eşleşme gerekçesi",
  discovery: "Keşif ajanı",
  summary: "Profil özeti",
  doc: "Belge okuma (görsel)",
  offers: "Teklif karşılaştırma",
  embed: "Embedding",
  smoke: "Smoke testi",
};

function modelName(id: string) {
  if (id.includes("muse")) return "Muse Glimmer";
  if (id.includes("claude")) return "Claude";
  if (id === "kural-yedegi") return "Kural yedeği";
  if (id.includes("embedding")) return "Embedding";
  return id;
}

export function TransparencyPanel() {
  const [open, setOpen] = useState(false);
  const [calls, setCalls] = useState<Call[]>([]);
  const [totals, setTotals] = useState<Totals | null>(null);
  const [fresh, setFresh] = useState(0);
  const sinceRef = useRef(0);
  const clearedRef = useRef(0);

  useEffect(() => {
    let stop = false;
    async function poll() {
      if (document.hidden) return; // sekme arka plandayken sorma
      try {
        const r = await fetch(`/api/llm-calls?since=${sinceRef.current}`, { cache: "no-store" });
        if (!r.ok) return;
        const j = (await r.json()) as { calls: Call[]; totals: Totals };
        if (stop) return;
        setTotals(j.totals);
        const incoming = j.calls.filter((c) => c.id > clearedRef.current);
        if (incoming.length) {
          sinceRef.current = Math.max(sinceRef.current, ...incoming.map((c) => c.id));
          setCalls((old) => [...incoming, ...old].slice(0, 80));
          setFresh((n) => n + incoming.length);
        }
      } catch {
        /* panel asla ekranı bozmaz */
      }
    }
    poll();
    const t = setInterval(poll, open ? 2000 : 15000); // kapalıyken seyrek: sadece "yeni" sayacı için
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          setFresh(0);
        }}
        className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-lg hover:bg-indigo-700"
      >
        <span className="relative flex h-2 w-2">
          {fresh > 0 && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />}
          <span className="relative inline-flex h-2 w-2 rounded-full bg-white" />
        </span>
        AI paneli{fresh > 0 ? ` · ${fresh} yeni` : ""}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onClick={() => setOpen(false)}>
          <aside
            className="flex h-full w-full max-w-xl flex-col bg-white text-neutral-900 shadow-2xl [color-scheme:light]"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="border-b border-neutral-200 px-5 py-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="font-semibold">Şeffaflık paneli</h2>
                  <p className="text-xs text-neutral-600">Modelin her çağrısı: amaç, model, araçlar, çıktı, süre, maliyet</p>
                </div>
                <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-2 py-1 text-neutral-600 hover:bg-neutral-100" aria-label="Kapat">
                  ✕
                </button>
              </div>
              {totals && (
                <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                  <Stat label="Çağrı" value={String(totals.count)} />
                  <Stat label="Başarılı" value={String(totals.ok)} />
                  <Stat label="Ort. süre" value={totals.avgLatencyMs != null ? `${(totals.avgLatencyMs / 1000).toFixed(1)} sn` : "—"} />
                  <Stat label="Maliyet" value={`$${totals.costUsd.toFixed(4)}`} />
                </div>
              )}
              <div className="mt-2 flex justify-between text-xs text-neutral-600">
                <span>Son 6 saat · Muse Glimmer başarılı çağrı: {totals?.museCalls ?? 0}</span>
                <button
                  type="button"
                  className="underline"
                  onClick={() => {
                    clearedRef.current = sinceRef.current;
                    setCalls([]);
                  }}
                >
                  Listeyi temizle
                </button>
              </div>
            </header>
            <ol className="flex-1 divide-y divide-neutral-100 overflow-y-auto">
              {calls.length === 0 && <li className="px-5 py-10 text-center text-sm text-neutral-600">Henüz çağrı yok. Bir talep gönder ya da sohbete yaz.</li>}
              {calls.map((c) => (
                <CallRow key={c.id} c={c} />
              ))}
            </ol>
          </aside>
        </div>
      )}
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-neutral-50 px-2 py-1.5">
      <p className="text-sm font-semibold tabular-nums">{value}</p>
      <p className="text-[11px] text-neutral-600">{label}</p>
    </div>
  );
}

function CallRow({ c }: { c: Call }) {
  const time = new Date(c.at).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const tone = !c.ok ? "bg-red-50 text-red-700" : c.model === "kural-yedegi" ? "bg-neutral-100 text-neutral-700" : c.model.includes("muse") ? "bg-indigo-50 text-indigo-700" : "bg-amber-50 text-amber-800";
  return (
    <li className="px-5 py-3">
      <details>
        <summary className="cursor-pointer list-none">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${tone}`}>{modelName(c.model)}</span>
              <span className="truncate text-sm font-medium">{TASK[c.task] ?? c.task}</span>
              {c.fallbackUsed && <span className="shrink-0 rounded bg-amber-100 px-1.5 text-[11px] text-amber-800">yedek model</span>}
            </div>
            <span className="shrink-0 text-xs text-neutral-600 tabular-nums">{time}</span>
          </div>
          <p className="mt-1 text-xs text-neutral-600 tabular-nums">
            {c.ok ? "✓" : "✗"} {c.latencyMs != null ? `${c.latencyMs} ms` : ""}
            {c.inputTokens != null ? ` · ${c.inputTokens}→${c.outputTokens ?? 0} token` : ""}
            {c.costUsd != null ? ` · $${c.costUsd.toFixed(5)}` : ""}
            {c.promptVersion ? ` · ${c.promptVersion}` : ""}
          </p>
          {c.error && <p className="mt-1 text-xs text-red-700">{c.error}</p>}
        </summary>
        <div className="mt-2 space-y-2">
          {c.input && <Block title="Girdi" body={c.input} />}
          {c.toolCalls && c.toolCalls !== "[]" && <Block title="Tool çağrıları" body={c.toolCalls} />}
          {c.output && <Block title="Dönen JSON" body={c.output} />}
        </div>
      </details>
    </li>
  );
}

function Block({ title, body }: { title: string; body: string }) {
  return (
    <div>
      <p className="text-[11px] font-medium uppercase tracking-wide text-neutral-600">{title}</p>
      <pre className="mt-1 max-h-64 overflow-auto rounded-lg bg-neutral-950 p-3 text-[11px] leading-relaxed text-neutral-100">{body}</pre>
    </div>
  );
}

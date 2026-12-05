"use client";

import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { setConsent } from "@/components/consents";
import { aiErrorText, ErrorBox, RequireRole } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/store";

interface Msg {
  id: string;
  body: string;
  mine: boolean;
  masked: boolean;
  createdAt: string;
}

interface Insights {
  available: boolean;
  seller?: string;
  summary?: { conversations: number; newSeller: boolean; top: string[] } | null;
  risks?: { level: "yuksek" | "orta" | "bilgi"; text: string }[];
  next?: string[];
  consent?: { mine: boolean; other: boolean };
}

/** Alıcıya: satıcının geçmişinden risk uyarısı ve sıradaki adım önerisi (mesaj sayısı değiştikçe yenilenir) */
function InsightsPanel({ id, count }: { id: string; count: number }) {
  const [d, setD] = useState<Insights | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api<Insights>(`/conversations/${id}/karne`).then(setD).catch(() => setD(null)), [id]);
  useEffect(() => {
    void load();
  }, [load, count]);
  if (d && !d.available && d.consent) {
    // Yazışma analizi açık rıza ister: rıza yoksa kutu yerine kısa bir davet, karşı taraf vermediyse sessiz not
    if (!d.consent.mine)
      return (
        <div className="card card-flat mt-insights consent-invite">
          <div>
            <strong>Satıcı hakkında öneri kutusu kapalı</strong>
            <div className="subtle">
              Yazışmalarınızın analizine izin verirseniz burada satıcının geçmişinden risk uyarısı ve sıradaki adım önerisi görünür.{" "}
              <Link href="/yasal/acik-riza">Açık Rıza Metni</Link>
            </div>
          </div>
          <button
            className="btn btn-sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await setConsent("sohbet_analizi", true);
                await load();
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Kaydediliyor…" : "İzin ver"}
          </button>
        </div>
      );
    return <div className="subtle consent-note">Bu satıcı yazışma analizine izin vermediği için öneri kutusu gösterilmiyor.</div>;
  }
  if (!d?.available) return null;
  return (
    <div className="card card-flat mt-insights" style={{ padding: 16 }}>
      <div className="row-between">
        <span className="eyebrow">Satıcı hakkında · geçmiş pazarlıklardan</span>
        {d.summary?.newSeller && <span className="badge badge-warn">Yeni satıcı · az veri</span>}
      </div>
      {d.summary && d.summary.top.length > 0 && (
        <div className="subtle">
          Güçlü yanları: {d.summary.top.join(", ")} ({d.summary.conversations} geçmiş sohbet)
        </div>
      )}
      {d.risks && d.risks.length > 0 && (
        <ul className="mt-risks" style={{ marginTop: 4 }}>
          {d.risks.map((k, i) => (
            <li key={i} className={k.level}>
              <span className="mt-dot" /> {k.text}
            </li>
          ))}
        </ul>
      )}
      {d.next && d.next.length > 0 && (
        <>
          <span className="eyebrow">Sıradaki adım</span>
          <ul className="mt-tips" style={{ marginTop: 0 }}>
            {d.next.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Chat() {
  const { id } = useParams<{ id: string }>();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const { me } = useAuth();
  const isSeller = me?.org.type === "SELLER";
  const [suggest, setSuggest] = useState<{ intent: string; facts_used: string[] } | null>(null);
  const [suggesting, setSuggesting] = useState(false);

  const askAi = async () => {
    setSuggesting(true);
    setError(null);
    try {
      const r = await api<{ reply: string; intent: string; facts_used: string[] }>(`/ai/conversations/${id}/suggest-reply`, { method: "POST", body: {} });
      setText(r.reply);
      setSuggest({ intent: r.intent, facts_used: r.facts_used });
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setSuggesting(false);
    }
  };

  const load = useCallback(() => api<Msg[]>(`/conversations/${id}/messages`).then(setMsgs).catch((e) => setError(errMsg(e))), [id]);

  useEffect(() => {
    void load();
    // MVP: 5 sn'de bir yenile. Faz 2: WebSocket.
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs.length]);

  const send = async () => {
    if (!text.trim()) return;
    try {
      const r = await api(`/conversations/${id}/messages`, { body: { body: text } });
      setText("");
      setSuggest(null);
      setWarning(r.warning ?? null);
      await load();
    } catch (e) {
      setError(errMsg(e));
    }
  };

  return (
    <div className="card stack" style={{ maxWidth: 760, margin: "0 auto" }}>
      <div className="row-between">
        <h2 style={{ margin: 0 }}>Sohbet</h2>
        <span className="eyebrow">Platform içi · kaçak koruması açık</span>
      </div>
      <div className="chat">
        {msgs.length === 0 && <div className="empty">İlk mesajı siz yazın: renk, termin, toplu alım fiyatı…</div>}
        {msgs.map((m) => (
          <div key={m.id} className={`bubble ${m.mine ? "mine" : ""}`}>
            {m.body}
            <div className="meta">
              {new Date(m.createdAt).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
              {m.masked && " · platform dışı girişim işaretlendi"}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {!isSeller && <InsightsPanel id={id} count={msgs.length} />}
      {warning && <div className="alert alert-warn">{warning}</div>}
      <ErrorBox error={error} />
      {suggest && (
        <div className="alert alert-info" style={{ fontSize: 13 }}>
          <span className="mono" style={{ fontSize: 11, letterSpacing: "0.08em" }}>AI TASLAK · {suggest.intent}</span>
          {suggest.facts_used.length > 0 && <div>Kullanılan bilgi: {suggest.facts_used.join(" · ")}</div>}
          <div>Göndermeden önce kontrol edin.</div>
        </div>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        {isSeller && (
          <button type="button" className="btn" onClick={askAi} disabled={suggesting} style={{ whiteSpace: "nowrap" }}>
            {suggesting ? "Yazıyor…" : "AI cevap öner"}
          </button>
        )}
        <textarea
          rows={text.length > 70 ? 3 : 1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder="Mesajınızı yazın"
          style={{ resize: "none" }}
        />
        <button className="btn btn-primary">Gönder</button>
      </form>
    </div>
  );
}

export default function ChatPage() {
  return (
    <RequireRole roles={["BUYER", "SELLER"]}>
      <Chat />
    </RequireRole>
  );
}

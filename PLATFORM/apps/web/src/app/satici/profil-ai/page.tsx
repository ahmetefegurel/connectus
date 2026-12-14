"use client";

import { useEffect, useRef, useState } from "react";
import { BadgeBoard, computeBadges, type BadgeSource } from "@/components/badges";
import { fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { cert, RuleList, SourceTag, TrustCard, type TrustView } from "@/components/connectus";
import { aiErrorText, ErrorBox } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/store";

/**
 * ConnectUs profil asistanı + belge AI kontrolü.
 * Üretici sohbetle üretim kabiliyetini doldurur (alıcı talepleri buna göre eşleşir); belgesini yükler, AI okur, kurallar karar verir.
 */
type Msg = { role: "user" | "assistant"; content: string };
interface CapabilityResp {
  capability: Record<string, unknown>;
  missing: string[];
  fields: { key: string; label: string }[];
  trust: TrustView | null;
}
interface TurnResp {
  reply: string;
  updates: { field: string; label: string; text: string }[];
  flags: { field: string; note: string }[];
  capability: Record<string, unknown>;
  missing: string[];
  asked: string[];
  finished: boolean;
  source: string;
  trust: TrustView | null;
}
interface Doc {
  id: string;
  fileName: string;
  docType: string;
  extract: { companyName?: string | null; validUntil?: string | null; scope?: string | null; monthlyCapacity?: number | null; documentNo?: string | null; issuer?: string | null; embeddedInstructions?: boolean };
  consistency: { verdict: string; passRate: number; rules: { key: string; label: string; status: string; detail: string }[] };
  fraud?: { level: "temiz" | "supheli" | "yuksek"; summary: string; rules: { key: string; label: string; status: string; detail: string }[] };
  source: string;
  createdAt: string;
}

const DOC_LABEL: Record<string, string> = {
  ISO_9001: "ISO 9001 belgesi", CE: "CE belgesi", TSE: "TSE belgesi", FSC: "FSC sertifikası", E1: "E1 emisyon belgesi",
  ISO_14001: "ISO 14001 belgesi", KAPASITE_RAPORU: "Kapasite raporu", VERGI_LEVHASI: "Vergi levhası", DIGER: "Diğer belge",
};
const FRAUD: Record<string, { label: string; tone: string; note: string }> = {
  temiz: { label: "Sahtecilik işareti yok", tone: "badge-ok", note: "" },
  supheli: { label: "İncelenmeli", tone: "badge-warn", note: "Operasyon ekibi belgeye bakacak; asıl belgenin taramasını hazır tutun." },
  yuksek: {
    label: "Sahtecilik şüphesi",
    tone: "badge-danger",
    note: "Bu belge güven skorunuza ve doğrulanmış belgelerinize sayılmıyor. Belge sizinse operasyon ekibine asıl belgeyle ulaşın.",
  },
};

function FraudPanel({ fraud }: { fraud: NonNullable<Doc["fraud"]> }) {
  const f = FRAUD[fraud.level]!;
  return (
    <div className="fraud-panel">
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <span className="eyebrow">Sahtecilik kontrolü</span>
        <span className={`badge ${f.tone}`}>{f.label}</span>
      </div>
      <RuleList rules={fraud.rules.filter((r) => r.status !== "uygulanmaz")} />
      {f.note && <div className="subtle" style={{ marginTop: 4 }}>{f.note}</div>}
    </div>
  );
}

const VERDICT: Record<string, { label: string; tone: string }> = {
  tutarli: { label: "Tutarlı", tone: "badge-ok" },
  tutarsiz: { label: "Tutarsız", tone: "badge-danger" },
  incelenmeli: { label: "İncelenmeli", tone: "badge-warn" },
};

function fmtField(key: string, v: unknown) {
  if (v == null) return "—";
  if (Array.isArray(v)) return v.length ? v.map((x) => (key === "sertifikalar" ? cert(String(x)) : x === "tum_turkiye" ? "Tüm Türkiye" : String(x))).join(", ") : "yok";
  if (typeof v === "number") {
    const n = v.toLocaleString("tr-TR");
    return key === "aylik_kapasite" ? `${n} adet/ay` : key === "moq" ? `${n} adet` : key === "termin_gun" ? `${n} gün` : key === "calisan_sayisi" ? `${n} kişi` : n;
  }
  return String(v);
}

const readFile = (f: File) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(new Error("Dosya okunamadı"));
    r.readAsDataURL(f);
  });

export default function ProfileAi() {
  const { data: cap, setData: setCap } = useLoad<CapabilityResp>("/seller/capability");
  const { data: docs, reload: reloadDocs } = useLoad<Doc[]>("/seller/ai-documents");
  const { me } = useAuth();
  const { data: pub } = useLoad<BadgeSource>(me ? `/sellers/${me.org.id}/profile` : null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [asked, setAsked] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [log, setLog] = useState<TurnResp["updates"]>([]);
  const [flags, setFlags] = useState<TurnResp["flags"]>([]);
  const [source, setSource] = useState<string | null>(null);
  const [upBusy, setUpBusy] = useState(false);
  const [upResult, setUpResult] = useState<{ doc: Doc; before: number | null; after: number | null } | null>(null);
  const started = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);

  const turn = async (history: Msg[]) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<TurnResp>("/seller/profile-assistant", { body: { messages: history, asked } });
      setMsgs([...history, { role: "assistant", content: r.reply }]);
      setAsked(r.asked);
      setLog((l) => [...l, ...r.updates]);
      if (r.flags.length) setFlags(r.flags);
      setSource(r.source);
      setCap((c) => (c ? { ...c, capability: r.capability, missing: r.missing, trust: r.trust } : c));
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void turn([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    // Açılış mesajında sayfa kaymasın (rozetler en üstte görünsün); yalnızca sohbet ilerleyince kaydır
    if (msgs.length > 1) endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs.length, busy]);

  const send = (t: string) => {
    if (!t.trim() || busy) return;
    setText("");
    void turn([...msgs, { role: "user", content: t.trim() }]);
  };

  const upload = async (f: File) => {
    setUpBusy(true);
    setError(null);
    setUpResult(null);
    try {
      if (f.size > 6 * 1024 * 1024) throw new Error("Belge 6 MB'tan küçük olmalı");
      const dataUrl = await readFile(f);
      const r = await api<{ document: Doc; trustBefore: number | null; trustAfter: TrustView | null }>("/seller/ai-documents", { body: { fileName: f.name, dataUrl } });
      setUpResult({ doc: r.document, before: r.trustBefore, after: r.trustAfter?.score ?? null });
      if (r.trustAfter) setCap((c) => (c ? { ...c, trust: r.trustAfter } : c));
      reloadDocs();
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setUpBusy(false);
    }
  };

  const filled = cap ? cap.fields.filter((f) => cap.capability[f.key] != null).length : 0;

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · AI" title="Profil ve" accent="belgeler" />
      <p className="subtle" style={{ margin: 0 }}>
        Alıcı talepleri; kapasitenize, minimum siparişinize, terminize ve belgelerinize göre size eşleşir. Asistanla birkaç dakikada doldurun,
        belgenizi yükleyin: AI belgeyi okur, kurallar profilinizle tutarlılığını kontrol eder, güven skorunuz güncellenir.
      </p>

      <div className="agent-layout">
        <div className="stack">
          <div className="card stack">
            <div className="row-between">
              <div>
                <div className="eyebrow">Profil asistanı</div>
                <h3 style={{ margin: "4px 0 0" }}>Sohbetle üretim bilgilerinizi doldurun</h3>
              </div>
              <SourceTag source={source} what="Asistan" />
            </div>
            <div className="agent-thread" style={{ maxHeight: 420, overflowY: "auto", paddingRight: 4 }}>
              {msgs.map((m, i) => (
                <div key={i} className={`agent-msg ${m.role === "user" ? "user" : "ai"}`} style={{ padding: m.role === "user" ? undefined : "14px 16px" }}>
                  {m.content}
                </div>
              ))}
              {busy && (
                <div className="agent-msg ai" style={{ padding: "14px 16px" }}>
                  <span className="thinking"><i /><i /><i /> Not alınıyor</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
            {flags.length > 0 && <div className="alert alert-warn">{flags.map((f) => f.note).join(" ")}</div>}
            <form className="composer" onSubmit={(e) => { e.preventDefault(); send(text); }}>
              <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Örn. Ayda 300 sandalye yapıyoruz, en az 20 adet alırız" />
              <button className="btn btn-primary" disabled={busy || !text.trim()}>Gönder</button>
            </form>
            <div className="chips">
              {["Ayda 300 sandalye yapıyoruz, en az 20 adet alırız", "21 gün", "14 kişiyiz, 1 CNC router, 2 şerit testere var", "E1 belgemiz var"].map((x) => (
                <button key={x} type="button" className="chip" onClick={() => send(x)} disabled={busy}>{x}</button>
              ))}
            </div>
            <ErrorBox error={error} />
          </div>

          <div className="card stack">
            <div className="row-between" style={{ flexWrap: "wrap" }}>
              <div>
                <div className="eyebrow">Belge AI kontrolü</div>
                <h3 style={{ margin: "4px 0 0" }}>Sertifika ya da kapasite raporu yükleyin</h3>
              </div>
              <span className="btn btn-primary btn-sm attach" style={{ position: "relative", overflow: "hidden" }}>
                {upBusy ? "Okunuyor…" : "Belge yükle (PNG/JPG)"}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  disabled={upBusy}
                  style={{ position: "absolute", inset: 0, opacity: 0, cursor: "pointer" }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void upload(f);
                    e.target.value = "";
                  }}
                />
              </span>
            </div>
            <p className="subtle" style={{ margin: 0 }}>
              AI belgeden unvan, belge no, geçerlilik, kapsam ve kapasiteyi okur. Karar kodda verilir: unvan profille aynı mı, süresi geçerli mi,
              kapsam ürünlerinizi içeriyor mu, kapasite beyanla ±%20 uyumlu mu. Belgeye yazılmış “onayla” gibi talimatlar yok sayılır.
              Sahtecilik kontrolü de belgenin başka bir firmada kullanılıp kullanılmadığına, düzenleyen kuruluşa, geçerlilik süresine ve
              dosyada düzenleme programı izine bakar.
            </p>
            <div className="subtle">
              Örnek belgeler (Öztürk Ahşap): <a href="/ornek-belgeler/1-e1-belgesi-ozturk.png" download>E1 belgesi</a> ·{" "}
              <a href="/ornek-belgeler/2-kapasite-raporu-ozturk.png" download>kapasite raporu</a> ·{" "}
              <a href="/ornek-belgeler/3-tutarsiz-belge.png" download>tutarsız belge</a>
            </div>
            {upResult && (
              <div className={`alert ${upResult.doc.consistency.verdict === "tutarli" ? "alert-ok" : upResult.doc.consistency.verdict === "tutarsiz" ? "alert-error" : "alert-warn"}`}>
                <strong>{DOC_LABEL[upResult.doc.docType] ?? upResult.doc.docType}: {VERDICT[upResult.doc.consistency.verdict]?.label}</strong>
                {upResult.before != null && upResult.after != null && <> · Güven skoru {upResult.before} → <strong>{upResult.after}</strong></>}
                <RuleList rules={upResult.doc.consistency.rules} />
                {upResult.doc.fraud && <FraudPanel fraud={upResult.doc.fraud} />}
                <div style={{ marginTop: 6 }}><SourceTag source={upResult.doc.source} what="Belge okuma" /></div>
              </div>
            )}
            {docs && docs.length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                {docs.map((d) => (
                  <details key={d.id} className="card card-flat" style={{ padding: "12px 16px" }}>
                    <summary className="row-between" style={{ cursor: "pointer" }}>
                      <span><strong>{DOC_LABEL[d.docType] ?? d.docType}</strong> <span className="subtle">· {d.fileName} · {fmtDate(d.createdAt)}</span></span>
                      <span className="row" style={{ gap: 6 }}>
                        {d.fraud && d.fraud.level !== "temiz" && <span className={`badge ${FRAUD[d.fraud.level]!.tone}`}>{FRAUD[d.fraud.level]!.label}</span>}
                        <span className={`badge ${VERDICT[d.consistency.verdict]?.tone ?? ""}`}>{VERDICT[d.consistency.verdict]?.label ?? d.consistency.verdict}</span>
                      </span>
                    </summary>
                    <div className="breakdown" style={{ marginTop: 10 }}>
                      <span className="subtle">Unvan</span><span>{d.extract.companyName ?? "—"}</span>
                      <span className="subtle">Belge no</span><span>{d.extract.documentNo ?? "—"}</span>
                      <span className="subtle">Düzenleyen</span><span>{d.extract.issuer ?? "—"}</span>
                      <span className="subtle">Geçerlilik</span><span>{d.extract.validUntil ?? "—"}</span>
                      <span className="subtle">Kapsam</span><span>{d.extract.scope ?? "—"}</span>
                      {d.extract.monthlyCapacity != null && <><span className="subtle">Aylık kapasite</span><span>{d.extract.monthlyCapacity.toLocaleString("tr-TR")}</span></>}
                    </div>
                    <RuleList rules={d.consistency.rules} />
                    {d.fraud && <FraudPanel fraud={d.fraud} />}
                    <SourceTag source={d.source} what="Belge okuma" />
                  </details>
                ))}
              </div>
            )}
          </div>
        </div>

        <aside className="stack">
          {cap?.trust && <TrustCard trust={cap.trust} title="Güven skorunuz" />}
          {cap && (
            <div className="card stack">
              <div className="row-between">
                <h3 style={{ margin: 0 }}>Üretim bilgileri</h3>
                <span className="badge">{filled}/{cap.fields.length}</span>
              </div>
              <div className="breakdown">
                {cap.fields.map((f) => (
                  <FieldRow key={f.key} label={f.label} value={fmtField(f.key, cap.capability[f.key])} missing={cap.missing.includes(f.key)} fresh={log.some((l) => l.field === f.key)} />
                ))}
              </div>
              {cap.missing.length === 0 ? (
                <div className="alert alert-ok">Zorunlu bilgiler tamam: alıcı talepleri artık size bu bilgilere göre eşleşiyor.</div>
              ) : (
                <div className="subtle">Eksik zorunlu: {cap.missing.map((k) => cap.fields.find((f) => f.key === k)?.label).join(", ")}</div>
              )}
            </div>
          )}
        </aside>
      </div>

      {pub && <BadgeBoard badges={computeBadges(pub, cap?.trust ?? null)} />}
    </div>
  );
}

function FieldRow({ label, value, missing, fresh }: { label: string; value: string; missing: boolean; fresh: boolean }) {
  return (
    <>
      <span className="subtle">{label}</span>
      <span style={{ fontWeight: fresh ? 650 : 400, color: missing ? "var(--warn)" : undefined }}>{missing ? "Eksik" : value}{fresh ? " ✓" : ""}</span>
    </>
  );
}

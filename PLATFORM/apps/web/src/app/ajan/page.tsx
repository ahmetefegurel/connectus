"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { AiModeTabs, type AiMod } from "./modes";
import { Icon, type IconName } from "@/components/icons";
import { AiConsentPrompt } from "@/components/consents";
import { Markdown } from "@/components/markdown";
import { aiErrorText, RequireBuyer, Thumb } from "@/components/ui";
import { api } from "@/lib/api";
import { useCart } from "@/lib/store";

interface Step {
  tool: string;
  summary: string;
  found?: number;
}
interface ProposalItem {
  productId: string;
  variantId: string;
  title: string;
  color: string;
  packs: number;
  pieces: number;
  unitPrice: number;
  gross: number;
  sellerId: string;
  sellerName: string;
  packLabel: string;
  moqPacks: number;
}
interface AgentProduct {
  id: string;
  title: string;
  sellerName: string;
  manufacturerBadge: boolean;
  minUnitPrice: number;
  packLabel: string;
  image: string | null;
  unit: string;
  moqPacks: number;
  piecesPerPack: number;
  colors: string[];
  district: string | null;
  trust: "guclu" | "orta" | "yeni";
  recommended: boolean;
}
interface AgentResult {
  reply: string;
  steps: Step[];
  products: AgentProduct[];
  cart: { items: ProposalItem[]; totalGross: number; rationale: string } | null;
}
interface Turn {
  role: "user" | "assistant";
  content: string;
  image?: string;
  result?: AgentResult;
}

/** Alibaba AI Mode gibi: yazma kutusunun altında hazır görevler */
const TEMPLATES: { icon: IconName; tag: string; text: string }[] = [
  { icon: "sofa", tag: "Otel · restoran", text: "Otel restoranı için 40 döşemeli ahşap sandalye, adet 2.000 TL altı, üretici olsun" },
  { icon: "sofa", tag: "Kafe", text: "Kafeme 30 istiflenebilir metal sandalye ve 8 masa" },
  { icon: "tool", tag: "Atölye", text: "Atölyem için 10 kutu frenli menteşe ve 50 takım çekmece rayı" },
  { icon: "box", tag: "Mağaza", text: "Mağazam için 10 adet 160x200 yaylı yatak, Kayseri'den" },
  { icon: "tool", tag: "Nalbur", text: "Nalbur rafım için akülü matkap ve şeffaf silikon, en uygun fiyat" },
  { icon: "factory", tag: "Ofis", text: "Ofis kurulumu: 20 ergonomik ofis koltuğu ve 10 çalışma masası" },
];

/** Ajanın ne yaptığını teknik araç adları yerine sade dille: üstte kısa özet, ayrıntı açılır kutuda */
function WorkSummary({ steps }: { steps: Step[] }) {
  const searched = steps.filter((s) => s.tool === "search_products");
  const found = searched.reduce((n, s) => n + (s.found ?? 0), 0);
  const viewed = new Set(steps.filter((s) => s.tool === "get_product").map((s) => s.summary)).size;
  const priced = steps.some((s) => s.tool === "quote" || s.tool === "propose_cart");
  const cart = steps.some((s) => s.tool === "propose_cart" && s.summary.startsWith("Sepeti hazırladım"));
  const chips = [
    found > 0 && `${found} ürün tarandı`,
    viewed > 0 && `${viewed} ürün yakından incelendi`,
    priced && "Fiyat hesaplandı",
    cart && "Sepet hazırlandı",
  ].filter(Boolean) as string[];
  // Aynı cümleyi iki kez göstermeyelim
  const detail = steps.map((s) => s.summary).filter((x, i, a) => a.indexOf(x) === i);
  return (
    <div className="agent-work">
      <div className="agent-work-chips">
        {chips.map((c) => (
          <span key={c} className="agent-work-chip">
            <Icon name="check" size={13} />
            {c}
          </span>
        ))}
      </div>
      <details className="agent-work-detail">
        <summary>Nasıl buldum?</summary>
        <ol>
          {detail.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}

function ProductResult({ p }: { p: AgentProduct }) {
  const unit = p.unit === "ADET" || p.unit === "adet" ? "adet" : p.unit.toLocaleLowerCase("tr");
  return (
    <Link href={`/urun/${p.id}`} className={`agent-pcard ${p.recommended ? "is-rec" : ""}`}>
      <Thumb title={p.title} image={p.image ?? undefined} kicker={p.recommended ? "Önerilen" : "İncelendi"} />
      <div className="agent-pcard-body">
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {p.recommended && <span className="badge badge-brand">Önerilen</span>}
          {p.manufacturerBadge && <span className="badge badge-ok">Üretici</span>}
          {p.trust === "guclu" && (
            <span className="badge badge-info" title="Platformda diğer satıcıların çoğundan daha fazla sorunsuz işlem geçmişi var">
              Güçlü işlem geçmişi
            </span>
          )}
        </div>
        <div className="agent-pcard-title">{p.title}</div>
        <div className="subtle agent-pcard-seller">
          {p.sellerName}
          {p.district ? ` · ${p.district}` : ""}
        </div>
        <div className="agent-pcard-price">
          <span className="num">{formatTL(p.minUnitPrice)}</span> <span className="subtle">/ {unit} + KDV</span>
        </div>
        <div className="subtle agent-pcard-pack">
          {p.packLabel} · en az {p.moqPacks} paket ({(p.moqPacks * p.piecesPerPack).toLocaleString("tr-TR")} {unit})
        </div>
        {p.colors.length > 0 && (
          <div className="agent-pcard-colors">
            {p.colors.map((c) => (
              <span key={c} className="chip">
                {c}
              </span>
            ))}
          </div>
        )}
      </div>
    </Link>
  );
}

/** Ajana yazma kutusu: ilk ekranda turuncu başlığın içinde büyük; sohbet başlayınca altta yapışık */
function Composer({ text, setText, busy, onSend, hero }: { text: string; setText: (v: string) => void; busy: boolean; onSend: () => void; hero?: boolean }) {
  return (
    <form
      className={`composer${hero ? " composer-hero" : ""}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() && !busy) onSend();
      }}
    >
      <span className="composer-ico" aria-hidden>
        <Icon name="spark" size={hero ? 22 : 18} />
      </span>
      <input
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={hero ? "Örn. otel restoranı için 40 döşemeli ahşap sandalye, adet 2.000 TL altı" : "Ajana yaz…"}
        aria-label="Ajana yaz"
        autoFocus={hero}
      />
      <button className={`btn ${hero ? "btn-accent btn-lg" : "btn-primary"}`} disabled={busy || !text.trim()}>
        {hero ? <>Ajana gönder <Icon name="arrow" size={17} /></> : "Gönder"}
      </button>
    </form>
  );
}

function Agent() {
  const params = useSearchParams();
  const router = useRouter();
  const { setPacks } = useCart();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);
  const started = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);

  const proposal = [...turns].reverse().find((t) => t.result?.cart)?.result?.cart ?? null;

  // Yapay zekâ rızası yoksa sunucu modele hiç gitmez; isteği saklayıp rıza kartını gösteririz, onaylanınca aynı istek tekrar gider
  const [pendingConsent, setPendingConsent] = useState<{ content: string; img: string | null } | null>(null);
  const send = async (content: string, img: string | null) => {
    const next: Turn[] = [...turns, { role: "user", content, image: img ?? undefined }];
    setTurns(next);
    setText("");
    setBusy(true);
    setError(null);
    setAdded(false);
    try {
      const r = await api<AgentResult>("/ai/agent", {
        body: { messages: next.slice(-20).map((t) => ({ role: t.role, content: t.content })), image: img ?? undefined },
      });
      setTurns([...next, { role: "assistant", content: r.reply, result: r }]);
    } catch (e) {
      if ((e as { code?: string }).code === "AI_CONSENT_REQUIRED") {
        setTurns(turns);
        setPendingConsent({ content, img });
      } else setError(aiErrorText(e));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const q = params.get("q");
    if (q && !started.current) {
      started.current = true;
      void send(q, null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns.length, busy]);

  const addAll = () => {
    if (!proposal) return;
    for (const i of proposal.items) {
      setPacks(
        { variantId: i.variantId, packs: i.packs, productId: i.productId, title: i.title, color: i.color, sellerId: i.sellerId, sellerName: i.sellerName, packLabel: i.packLabel, moqPacks: i.moqPacks },
        i.packs,
      );
    }
    setAdded(true);
  };

  return (
    <div className="agent-layout">
      <div className="stack">
        <section className={`copper agent-head${turns.length > 0 || busy ? " slim" : ""}`}>
          <div className="eyebrow">Tedarik ajanı · araç kullanır, fiyatı motor hesaplar</div>
          <h1>
            Ne arıyorsan <span className="serif">söyle.</span>
          </h1>
          {turns.length === 0 && !busy && (
            <p className="agent-lead">Adet, bütçe, malzeme, ölçü ya da belge (E1, TSE) yaz. Ajan kataloğu tarar, minimum ve kademe fiyatını kontrol eder, sepeti önerir. Karar sende.</p>
          )}
          {turns.length === 0 && !busy && <Composer text={text} setText={setText} busy={busy} onSend={() => void send(text.trim(), null)} hero />}
        </section>

        {turns.length === 0 && !busy && (
          <div className="agent-examples">
            <div className="agent-examples-head">
              <span className="eyebrow">Örnek talepler</span>
              <span className="subtle">Birine bas, ajan hemen başlasın</span>
            </div>
            <div className="agent-ex-grid">
              {TEMPLATES.map((t) => (
                <button key={t.text} type="button" className="agent-ex" disabled={busy} onClick={() => void send(t.text, null)}>
                  <span className="agent-ex-ico"><Icon name={t.icon} size={17} /></span>
                  <span>
                    <span className="agent-ex-tag">{t.tag}</span>
                    <span className="agent-ex-text">{t.text}</span>
                  </span>
                  <Icon name="arrow" size={15} />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="agent-thread">
          {turns.map((t, idx) =>
            t.role === "user" ? (
              <div key={idx} className="agent-msg user">
                {t.content}
              </div>
            ) : (
              <div key={idx} className="agent-msg ai">
                {t.result && t.result.steps.length > 0 && <WorkSummary steps={t.result.steps} />}
                <Markdown text={t.content} />
                {t.result && t.result.products.length > 0 && (
                  <div className="agent-products">
                    {t.result.products.map((p) => (
                      <ProductResult key={p.id} p={p} />
                    ))}
                  </div>
                )}
              </div>
            ),
          )}
          {busy && (
            <div className="agent-msg ai">
              <span className="thinking">
                <i />
                <i />
                <i /> Katalog taranıyor, fiyatlar hesaplanıyor
              </span>
            </div>
          )}
          {pendingConsent && (
            <AiConsentPrompt
              onGranted={() => {
                const p = pendingConsent;
                setPendingConsent(null);
                void send(p.content, p.img);
              }}
            />
          )}
          {error && <div className="alert alert-error">{error}</div>}
          <div ref={endRef} />
        </div>

        {(turns.length > 0 || busy) && <Composer text={text} setText={setText} busy={busy} onSend={() => void send(text.trim(), null)} />}
      </div>

      <aside className="card proposal">
        <div className="eyebrow">Sepet önerisi</div>
        {!proposal ? (
          <p className="subtle" style={{ marginTop: 12 }}>
            Ajan bir sepet önerdiğinde burada görünür. Her satırın fiyatı Al Götür fiyat motorundan gelir; model fiyat
            uyduramaz.
          </p>
        ) : (
          <>
            <div style={{ marginTop: 8 }}>
              {proposal.items.map((i) => (
                <div key={i.variantId} className="proposal-line">
                  <strong style={{ fontSize: 14 }}>
                    {i.title} · {i.color}
                  </strong>
                  <span className="num" style={{ fontWeight: 600 }}>
                    {formatTL(i.gross)}
                  </span>
                  <span className="subtle">
                    {i.packs} paket · {i.pieces} adet · <span className="num">{formatTL(i.unitPrice)}</span>/adet
                  </span>
                  <span className="subtle">{i.sellerName}</span>
                </div>
              ))}
            </div>
            <hr className="divider" />
            <div className="row-between">
              <span className="muted">Toplam (KDV dahil)</span>
              <span className="price">{formatTL(proposal.totalGross)}</span>
            </div>
            {proposal.rationale && (
              <p className="subtle" style={{ marginTop: 10 }}>
                {proposal.rationale}
              </p>
            )}
            <div className="stack" style={{ marginTop: 16 }}>
              {added ? (
                <button className="btn btn-primary btn-block btn-lg" onClick={() => router.push("/sepet")}>
                  Sepete git ve ödemeyi seç
                </button>
              ) : (
                <button className="btn btn-accent btn-block btn-lg" onClick={addAll}>
                  {proposal.items.length} kalemi sepete ekle
                </button>
              )}
              <span className="subtle">Taksit ve havale seçenekleri sepette. Ödeme, teslim onayınızdan sonra satıcıya aktarılır.</span>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

function AiMode() {
  const params = useSearchParams();
  const router = useRouter();
  const mod = (params.get("mod") as AiMod | null) ?? "sepet";
  return <AiModeTabs mod={mod} onChange={(m) => router.replace(m === "sepet" ? "/ajan" : `/ajan?mod=${m}`, { scroll: false })} cart={<Agent />} />;
}

export default function AgentPage() {
  return (
    <RequireBuyer>
      <Suspense fallback={<div className="empty">Yükleniyor…</div>}>
        <AiMode />
      </Suspense>
    </RequireBuyer>
  );
}

"use client";

import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { AiModeTabs, type AiMod } from "./modes";
import { Icon } from "@/components/icons";
import { AiConsentPrompt } from "@/components/consents";
import { Markdown } from "@/components/markdown";
import { aiErrorText, downscaleImage, RequireBuyer, Thumb } from "@/components/ui";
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
const TEMPLATES = [
  "Otel restoranı için 40 döşemeli ahşap sandalye, adet 2.000 TL altı, üretici olsun",
  "Kafeme 30 istiflenebilir metal sandalye ve 8 masa",
  "Atölyem için 10 kutu frenli menteşe ve 50 takım çekmece rayı",
  "Mağazam için 10 adet 160x200 yaylı yatak, Kayseri'den",
  "Nalbur rafım için akülü matkap ve şeffaf silikon, en uygun fiyat",
  "Ofis kurulumu: 20 ergonomik ofis koltuğu ve 10 çalışma masası",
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

function Agent() {
  const params = useSearchParams();
  const router = useRouter();
  const { setPacks } = useCart();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [image, setImage] = useState<string | null>(null);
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
    setImage(null);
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
      // Ana sayfadaki "Fotoğrafla ara" görseli oturum deposundan gelir
      const photo = params.get("foto") ? sessionStorage.getItem("th_agent_photo") : null;
      if (photo) sessionStorage.removeItem("th_agent_photo");
      void send(q, photo);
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
        <section className="copper agent-head">
          <div className="eyebrow" style={{ marginBottom: 12 }}>Tedarik ajanı · araç kullanır, fiyatı motor hesaplar</div>
          <h1>
            Ne arıyorsan <span className="serif">söyle.</span>
          </h1>
          <p className="subtle" style={{ maxWidth: 56 + "ch", fontSize: 14 }}>
            Adet, bütçe, malzeme, ölçü, belge (E1, TSE) veya “bunun benzeri” diye fotoğraf. Ajan kataloğu tarar, minimum ve kademe fiyatını
            kontrol eder, sepeti önerir. Satın alma kararı sende.
          </p>
        </section>

        <div className="agent-thread">
          {turns.length === 0 && !busy && (
            <div className="card card-flat subtle">Örnek: “Otel restoranı için 40 döşemeli ahşap sandalye, adet 2.000 TL altı, üretici olsun.”</div>
          )}
          {turns.map((t, idx) =>
            t.role === "user" ? (
              <div key={idx} className="agent-msg user">
                {t.image && <img src={t.image} alt="" style={{ width: 96, borderRadius: 12, display: "block", marginBottom: 8 }} />}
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

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim() && !busy) void send(text.trim(), image);
          }}
        >
          <span className="btn btn-ghost btn-sm attach" title="Benzerini bulmak için fotoğraf ekle">
            Fotoğraf
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setImage(await downscaleImage(f));
                e.target.value = "";
              }}
            />
          </span>
          {image && (
            <span className="thumb-chip">
              <img src={image} alt="" />
              <button type="button" className="btn btn-ghost btn-sm" style={{ padding: 0 }} onClick={() => setImage(null)}>
                Kaldır
              </button>
            </span>
          )}
          <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder={image ? "Bu ürünün benzerini bul…" : "Ajana yaz…"} />
          <button className="btn btn-primary" disabled={busy || !text.trim()}>
            Gönder
          </button>
        </form>
        <div className="template-qs">
          {TEMPLATES.map((t) => (
            <button key={t} type="button" className="chip" disabled={busy} onClick={() => void send(t, null)}>
              {t}
            </button>
          ))}
        </div>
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

"use client";

/**
 * AI Mod (Alibaba AI Mode benzeri) — Al Götür'ün tedarik ajanının yanına ConnectUs sekmeleri:
 * Ürün ve sepet (mevcut ajan) · Tedarikçi karşılaştır · Tedarikçi denetimi · AI pazarlık.
 */
import { formatTL } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { fmtDate, useLoad } from "@/components/dashboard";
import { ComparisonView, NegotiationView, TrustBadge, VetView, type ComparisonResult, type NegotiationResult, type VetResult } from "@/components/connectus";
import { aiErrorText, ErrorBox } from "@/components/ui";
import { Icon, type IconName } from "@/components/icons";
import { api } from "@/lib/api";
import type { BuyerRfqDetail, MyRfq } from "../hesabim/teklifler/shared";

export type AiMod = "sepet" | "eslestir" | "karsilastir" | "denetim" | "pazarlik";

const MODS: { k: AiMod; title: string; text: string; icon: IconName; qs: string[] }[] = [
  { k: "sepet", icon: "cart", title: "Ürün bul ve sepet", text: "Katalogdan sepet önerir", qs: [] },
  { k: "eslestir", icon: "spark", title: "Satıcı eşleştir", text: "Karneyle nedenli sıralar", qs: [] },
  { k: "karsilastir", icon: "table", title: "Tedarikçi karşılaştır", text: "Teklifleri yan yana koyar", qs: ["Hangi tedarikçiyi seçmeliyim?", "En ucuz teklif neden önerilmedi?", "Belgesi doğrulanmış olan hangisi?"] },
  { k: "denetim", icon: "shield", title: "Tedarikçi denetimi", text: "Belge ve geçmişi inceler", qs: ["Bu firma güvenilir mi?", "Belgeleri gerçekten doğrulanmış mı?", "Hangi riskler var?"] },
  { k: "pazarlik", icon: "chat", title: "AI pazarlık", text: "Karşı teklif mesajı yazar", qs: ["Bu teklifte ne kadar indirim isteyebilirim?", "Satıcıya karşı teklif mesajı yaz"] },
];

export function AiModeTabs({ mod, onChange, cart }: { mod: AiMod; onChange: (m: AiMod) => void; cart: ReactNode }) {
  const router = useRouter();
  const active = MODS.find((m) => m.k === mod) ?? MODS[0]!;
  return (
    <div className="stack">
      <div className="aimode-tabs aimode-row" role="tablist" aria-label="AI Mod">
        {MODS.map((m) => (
          <button key={m.k} role="tab" aria-selected={mod === m.k} className={`aimode-tab${mod === m.k ? " active" : ""}`} onClick={() => (m.k === "eslestir" ? router.push("/eslestir") : onChange(m.k))}>
            <span className="aimode-ico"><Icon name={m.icon} size={19} /></span>
            <strong>{m.title}</strong>
            <span className="subtle">{m.text}</span>
          </button>
        ))}
      </div>
      {mod === "sepet" ? cart : mod === "karsilastir" ? <CompareMod qs={active.qs} /> : mod === "denetim" ? <VetMod qs={active.qs} /> : <NegotiateMod qs={active.qs} />}
    </div>
  );
}

/** Ajan dışındaki AI sayfalarında (ör. /eslestir) aynı sekme sırası */
export function AiModeNav({ current }: { current: AiMod }) {
  const router = useRouter();
  return (
    <div className="aimode-tabs aimode-row" role="tablist" aria-label="AI Mod">
      {MODS.map((m) => (
        <button key={m.k} role="tab" aria-selected={current === m.k} className={`aimode-tab${current === m.k ? " active" : ""}`} onClick={() => router.push(m.k === "eslestir" ? "/eslestir" : m.k === "sepet" ? "/ajan" : `/ajan?mod=${m.k}`)}>
          <span className="aimode-ico"><Icon name={m.icon} size={19} /></span>
          <strong>{m.title}</strong>
          <span className="subtle">{m.text}</span>
        </button>
      ))}
    </div>
  );
}

function Head({ title, accent, text }: { title: string; accent: string; text: string }) {
  return (
    <section className="copper agent-head">
      <div className="eyebrow" style={{ marginBottom: 12 }}>AI Mod · Muse Glimmer önce, kararlar kodda</div>
      <h1>
        {title} <span className="serif">{accent}</span>
      </h1>
      <p className="subtle" style={{ maxWidth: "60ch", fontSize: 14 }}>{text}</p>
    </section>
  );
}

function Templates({ qs, onPick }: { qs: string[]; onPick: () => void }) {
  if (!qs.length) return null;
  return (
    <div className="template-qs">
      {qs.map((q) => (
        <button key={q} className="chip" onClick={onPick}>{q}</button>
      ))}
    </div>
  );
}

function RfqPicker({ rfqs, value, onPick, onlyQuoted }: { rfqs: MyRfq[] | null; value: string | null; onPick: (id: string) => void; onlyQuoted?: boolean }) {
  if (!rfqs) return <div className="empty">Talepler yükleniyor…</div>;
  const list = rfqs.filter((r) => (onlyQuoted ? r.quoteCount > 0 : true));
  if (!list.length)
    return (
      <div className="card empty">
        {onlyQuoted ? "Teklif gelmiş bir talebiniz yok." : "Henüz talebiniz yok."} <Link href="/hesabim/teklifler" style={{ textDecoration: "underline" }}>Teklif talebi oluşturun</Link>, AI uygun üreticileri bulsun.
      </div>
    );
  return (
    <div className="chips">
      {list.map((r) => (
        <button key={r.id} className={`chip${value === r.id ? " active" : ""}`} onClick={() => onPick(r.id)}>
          {r.title.length > 52 ? `${r.title.slice(0, 50)}…` : r.title} · {r.quoteCount} teklif
        </button>
      ))}
    </div>
  );
}

function CompareMod({ qs }: { qs: string[] }) {
  const { data: rfqs } = useLoad<MyRfq[]>("/rfqs/mine");
  const [rfqId, setRfqId] = useState<string | null>(null);
  const [data, setData] = useState<ComparisonResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (id: string) => {
    setRfqId(id);
    setBusy(true);
    setError(null);
    setData(null);
    try {
      setData(await api<ComparisonResult>("/ai/compare", { body: { rfqId: id } }));
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    const first = rfqs?.find((r) => r.quoteCount > 0) ?? rfqs?.[0];
    if (first && !rfqId) void run(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rfqs]);
  return (
    <div className="stack">
      <Head title="Hangisini" accent="seçmeli?" text="Bir talebinizi seçin: gelen teklifler ve AI'ın eşleştirdiği üreticiler fiyat, termin, belge, kapasite ve geçmişe göre yan yana gelir. Öneri gerekçesiyle yazılır; seçim sizde." />
      <Templates qs={qs} onPick={() => rfqId && run(rfqId)} />
      <RfqPicker rfqs={rfqs} value={rfqId} onPick={run} />
      <ErrorBox error={error} />
      {busy && <div className="agent-msg ai"><span className="thinking"><i /><i /><i /> Tedarikçiler karşılaştırılıyor</span></div>}
      {data && <ComparisonView data={data} />}
    </div>
  );
}

type SupplierRow = { id: string; name: string; city: string; district: string | null; manufacturerBadge: boolean; verificationStatus: string };

function VetMod({ qs }: { qs: string[] }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<SupplierRow[] | null>(null);
  const [picked, setPicked] = useState<SupplierRow | null>(null);
  const [trust, setTrust] = useState<Record<string, { score: number; verifiedDocs: string[] }>>({});
  const [data, setData] = useState<VetResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      api<SupplierRow[]>(`/ai/suppliers${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`)
        .then((rows) => {
          setList(rows);
          const missing = rows.filter((r) => !trust[r.id]).map((r) => r.id);
          if (missing.length) return api<typeof trust>(`/orgs/trust?ids=${missing.join(",")}`).then((t2) => setTrust((old) => ({ ...old, ...t2 })));
        })
        .catch(() => setList([]));
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);
  const run = async (s: SupplierRow) => {
    setPicked(s);
    setOpen(false);
    setQ("");
    setBusy(s.id);
    setError(null);
    try {
      setData(await api<VetResult>("/ai/vet", { body: { sellerOrgId: s.id } }));
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="stack">
      <Head title="Bu firma" accent="güvenilir mi?" text="Firma kimliği (GİB), üretici rozeti, AI kontrolünden geçmiş belgeler (E1, FSC, TSE…), kapasite raporu ve platform geçmişi tek ekranda. Riskler ve sormanız gerekenler yazılır." />
      <Templates qs={qs} onPick={() => (picked ? run(picked) : list?.[0] && run(list[0]))} />

      <div className="vet-pick">
        <div className="vet-combo">
          <button type="button" className={`vet-field${open ? " open" : ""}`} onClick={() => setOpen(!open)} aria-expanded={open} aria-haspopup="listbox">
            <Icon name="search" size={18} />
            <span className={picked ? "" : "subtle"}>{picked ? picked.name : "Tedarikçi seç ya da ara"}</span>
            {picked && trust[picked.id] && <TrustBadge score={trust[picked.id]!.score} />}
            <Icon name="chevron" size={16} />
          </button>
          {open && (
            <div className="vet-menu" role="listbox">
              <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ad yaz: Demir, Siteler, Masko…" aria-label="Tedarikçi ara" />
              <div className="vet-list">
                {list === null && <div className="subtle" style={{ padding: 12 }}>Yükleniyor…</div>}
                {list?.length === 0 && <div className="subtle" style={{ padding: 12 }}>Eşleşen tedarikçi yok</div>}
                {(list ?? []).map((s) => (
                  <button key={s.id} type="button" role="option" aria-selected={picked?.id === s.id} className={`vet-opt${picked?.id === s.id ? " on" : ""}`} onClick={() => run(s)}>
                    <span>
                      <strong>{s.name}</strong>
                      <small>
                        {s.city}
                        {s.manufacturerBadge ? " · Üretici" : ""}
                      </small>
                    </span>
                    {trust[s.id] ? <TrustBadge score={trust[s.id]!.score} /> : <span className="subtle">…</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {picked && (
          <Link href={`/magaza/${picked.id}`} className="btn">
            <Icon name="store" size={16} /> Satıcı sayfasına git <Icon name="arrow" size={15} />
          </Link>
        )}
      </div>
      {open && <div className="dd-shade" onClick={() => setOpen(false)} />}
      {busy && <div className="subtle">Denetleniyor…</div>}
      <ErrorBox error={error} />
      {data && <VetView data={data} />}
    </div>
  );
}

function NegotiateMod({ qs }: { qs: string[] }) {
  const router = useRouter();
  const { data: rfqs } = useLoad<MyRfq[]>("/rfqs/mine");
  const [rfqId, setRfqId] = useState<string | null>(null);
  const [detail, setDetail] = useState<BuyerRfqDetail | null>(null);
  const [data, setData] = useState<NegotiationResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = async (id: string) => {
    setRfqId(id);
    setData(null);
    setError(null);
    try {
      setDetail(await api<BuyerRfqDetail>(`/rfqs/${id}`));
    } catch (e) {
      setError(aiErrorText(e));
    }
  };
  useEffect(() => {
    const first = rfqs?.find((r) => r.quoteCount > 0 && r.status === "OPEN");
    if (first && !rfqId) void pick(first.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rfqs]);
  const run = async (quoteId: string) => {
    if (!rfqId) return;
    setBusy(quoteId);
    setSent(false);
    setError(null);
    try {
      setData(await api<NegotiationResult>("/ai/negotiate", { body: { rfqId, quoteId } }));
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setBusy(null);
    }
  };
  const send = async (text: string) => {
    if (!data) return;
    setBusy("send");
    try {
      const conv = await api<{ id: string }>("/conversations", { body: { sellerOrgId: data.quote.sellerOrgId, productId: data.quote.productId ?? undefined } });
      await api(`/conversations/${conv.id}/messages`, { body: { body: text } });
      setSent(true);
      router.push(`/mesajlar/${conv.id}`);
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="stack">
      <Head title="Daha iyi fiyat," accent="kibarca." text="Gelen bir teklifi seçin: hedef fiyatınız, diğer teklifler ve satıcının kendi katalog kademesine göre gerçekçi bir karşı teklif hesaplanır, satıcıya gönderilecek mesaj hazırlanır. Göndermeden önce düzenleyebilirsiniz." />
      <Templates qs={qs} onPick={() => detail?.quotes[0] && run(detail.quotes[0].id)} />
      <RfqPicker rfqs={rfqs} value={rfqId} onPick={pick} onlyQuoted />
      <ErrorBox error={error} />
      {detail && detail.quotes.length > 0 && (
        <div className="card" style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr><th>Satıcı</th><th className="r">Birim fiyat</th><th className="r">Termin</th><th>Tarih</th><th></th></tr>
            </thead>
            <tbody>
              {detail.quotes.map((q) => (
                <tr key={q.id}>
                  <td style={{ fontWeight: 600 }}>{q.seller.legalName}</td>
                  <td className="r num">{formatTL(q.unitPrice)}</td>
                  <td className="r num">{q.leadTimeDays} gün</td>
                  <td className="subtle">{fmtDate(q.createdAt)}</td>
                  <td className="r">
                    <button className="btn btn-sm" onClick={() => run(q.id)} disabled={busy !== null || detail.status !== "OPEN"}>{busy === q.id ? "Hazırlanıyor…" : "Karşı teklif hazırla"}</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <NegotiationView key={data.quote.id} data={data} onSend={send} sending={busy === "send"} sent={sent} />}
    </div>
  );
}

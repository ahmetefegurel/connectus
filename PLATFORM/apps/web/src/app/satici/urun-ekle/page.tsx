"use client";

import { formatTL, orderedAssortment, tlToKurus } from "@tedarikhub/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { aiErrorText, downscaleImage, ErrorBox, RequireRole } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface Draft {
  isProduct: boolean;
  categorySlug: string;
  categoryId: string | null;
  title: string;
  description: string;
  attributes: Record<string, string>;
  colors: string[];
  packType: "SERI" | "KOLI";
  assortment: { size: string; count: number }[];
  unit: Unit;
  packName: string;
  piecesPerPack: number;
  confidence: number;
  warnings: string[];
}
interface DraftResult {
  draft: Draft;
  priceHint: { minUnitPrice: number; maxUnitPrice: number; basedOn: number } | null;
  similar: { id: string; title: string; minUnitPrice: number }[];
}

type Unit = "adet" | "kg" | "litre" | "metre" | "paket";
const UNITS: Unit[] = ["adet", "kg", "litre", "metre", "paket"];
const PACK_NAMES = ["koli", "kasa", "çuval", "teneke", "paket", "düzine", "rulo"];
const DEFAULT_ATTRS = [
  { k: "Malzeme", v: "" },
  { k: "Menşei", v: "" },
];

function Studio() {
  const [cats, setCats] = useState<{ id: string; name: string; sector: string }[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
  const [hint, setHint] = useState("");
  const [ai, setAi] = useState<DraftResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiFilled, setAiFilled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<{ id: string; title: string } | null>(null);

  // form
  const [categoryId, setCategoryId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [attrs, setAttrs] = useState<{ k: string; v: string }[]>(DEFAULT_ATTRS);
  const [unit, setUnit] = useState<Unit>("adet");
  const [packName, setPackName] = useState("koli");
  const [colors, setColors] = useState("");
  const [packType, setPackType] = useState<"SERI" | "KOLI">("SERI");
  const [sizes, setSizes] = useState<{ size: string; count: number }[]>([
    { size: "S", count: 1 },
    { size: "M", count: 2 },
    { size: "L", count: 2 },
    { size: "XL", count: 1 },
  ]);
  const [pieces, setPieces] = useState(12);
  const [moq, setMoq] = useState(2);
  const [stock, setStock] = useState(50);
  const [tiers, setTiers] = useState<{ minPacks: number; tl: string }[]>([
    { minPacks: 2, tl: "" },
    { minPacks: 10, tl: "" },
  ]);

  useEffect(() => {
    api("/categories").then(setCats).catch(() => setCats([]));
  }, []);

  const onPhoto = async (f: File) => {
    setError(null);
    const [big, small] = await Promise.all([downscaleImage(f, 1600), downscaleImage(f, 640, 0.78)]);
    setPhoto(big);
    setThumb(small);
    setAi(null);
    setAiFilled(false);
    setCreated(null);
  };

  const runAi = async () => {
    if (!photo) return;
    setAiBusy(true);
    setError(null);
    try {
      const r = await api<DraftResult>("/ai/listing-draft", { body: { image: photo, hint: hint || undefined } });
      setAi(r);
      const d = r.draft;
      if (!d.isProduct) {
        setError("Görselde satılabilir bir ürün tespit edilmedi. Farklı bir fotoğraf deneyin veya formu elle doldurun.");
        return;
      }
      if (d.categoryId) setCategoryId(d.categoryId);
      setTitle(d.title);
      setDescription(d.description);
      const a = Object.entries(d.attributes).filter(([, v]) => v).map(([k, v]) => ({ k, v }));
      setAttrs(a.length ? a : DEFAULT_ATTRS);
      setColors(d.colors.join(", "));
      setPackType(d.packType);
      setUnit(d.unit);
      setPackName(d.packType === "SERI" ? "seri" : d.packName || "koli");
      if (d.packType === "SERI" && d.assortment.length) setSizes(d.assortment);
      if (d.packType === "KOLI") setPieces(d.piecesPerPack);
      if (r.priceHint) {
        const mid = Math.round((r.priceHint.minUnitPrice + r.priceHint.maxUnitPrice) / 2 / 100);
        setTiers([
          { minPacks: 2, tl: String(mid) },
          { minPacks: 10, tl: String(Math.round(mid * 0.92)) },
        ]);
      }
      setAiFilled(true);
    } catch (e) {
      setError(aiErrorText(e));
    } finally {
      setAiBusy(false);
    }
  };

  const perPack = packType === "SERI" ? sizes.reduce((a, s) => a + (s.count || 0), 0) : pieces;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const colorList = colors.split(",").map((c) => c.trim()).filter(Boolean);
      const r = await api<{ id: string; title: string }>("/seller/products", {
        body: {
          categoryId,
          title,
          description: description || undefined,
          packType,
          assortment: packType === "SERI" ? Object.fromEntries(sizes.filter((s) => s.size && s.count > 0).map((s) => [s.size, s.count])) : undefined,
          piecesPerPack: packType === "KOLI" ? pieces : undefined,
          moqPacks: moq,
          unit: packType === "SERI" ? "adet" : unit,
          packName: packType === "SERI" ? "seri" : packName,
          attributes: Object.fromEntries(attrs.filter((a) => a.k.trim() && a.v.trim()).map((a) => [a.k.trim(), a.v.trim()])),
          images: thumb ? [thumb] : [],
          variants: (colorList.length ? colorList : ["Standart"]).map((color) => ({ color, stockPacks: stock })),
          tiers: tiers.filter((t) => t.tl).map((t) => ({ minPacks: t.minPacks, unitPrice: tlToKurus(Number(t.tl.replace(",", "."))) })),
        },
      });
      setCreated({ id: r.id, title: r.title ?? title });
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const sector = cats.find((c) => c.id === categoryId)?.sector;
  const optWord = sector === "Mobilya" ? "Renk / ahşap tonu" : "Seçenekler (renk, ölçü, kaplama)";
  const u = packType === "SERI" ? "adet" : unit;
  const pn = packType === "SERI" ? "seri" : packName;
  const aiTag = aiFilled ? <span className="ai-tag">AI</span> : null;

  return (
    <div className="stack-lg">
      <div className="page-title">
        <h1 style={{ margin: 0 }}>
          Ürün <span className="serif">stüdyosu</span>
        </h1>
        <span className="eyebrow">Fotoğraf → ilan taslağı → yayın</span>
      </div>

      <div className="layout-detail">
        <div className="stack">
          <label className="dropzone">
            <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onPhoto(e.target.files[0])} />
            {photo ? (
              <>
                <img src={photo} alt="Ürün fotoğrafı" />
                {aiBusy && <div className="scan" />}
              </>
            ) : (
              <div className="stack" style={{ maxWidth: 300 }}>
                <div className="eyebrow">Adım 1</div>
                <h3 style={{ margin: 0 }}>Ürünün fotoğrafını bırak</h3>
                <span className="subtle">Sandalye, koltuk, dolap, menteşe, el aleti… Telefon fotoğrafı yeter; tarayıcıda küçültülür.</span>
              </div>
            )}
          </label>
          <div className="row">
            <input value={hint} onChange={(e) => setHint(e.target.value)} placeholder="Not (isteğe bağlı): ör. masif gürgen, koli 2 · frenli menteşe kutu 100" />
            <button className="btn btn-primary" disabled={!photo || aiBusy} onClick={runAi} style={{ whiteSpace: "nowrap" }}>
              {aiBusy ? "Okunuyor…" : "AI ile ilanı doldur"}
            </button>
          </div>

          {ai && (
            <div className="card stack" style={{ padding: 20 }}>
              <div className="row-between">
                <span className="eyebrow">Model çıktısı</span>
                <span className="badge badge-brand num">güven %{Math.round(ai.draft.confidence * 100)}</span>
              </div>
              {ai.draft.warnings.length > 0 && (
                <div className="alert alert-warn">
                  {ai.draft.warnings.map((w) => (
                    <div key={w}>{w}</div>
                  ))}
                </div>
              )}
              {ai.priceHint ? (
                <div>
                  <div className="subtle">Benzer {ai.priceHint.basedOn} ilanın en düşük {u} fiyatı (KDV hariç)</div>
                  <div className="price num">
                    {formatTL(ai.priceHint.minUnitPrice)}
                    {ai.priceHint.maxUnitPrice !== ai.priceHint.minUnitPrice && ` – ${formatTL(ai.priceHint.maxUnitPrice)}`}
                  </div>
                  <div className="subtle">Fiyatı model değil, katalog verisi öneriyor. Son karar sizin.</div>
                </div>
              ) : (
                <span className="subtle">Bu kategoride karşılaştırılacak ilan yok.</span>
              )}
              {ai.similar.length > 0 && (
                <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
                  {ai.similar.map((s) => (
                    <Link key={s.id} href={`/urun/${s.id}`} className="badge" target="_blank">
                      {s.title} · {formatTL(s.minUnitPrice)}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="card stack">
          <div className="row-between">
            <span className="eyebrow">Adım 2 · İlanı kontrol et</span>
            {aiFilled && <span className="badge badge-brand">AI ile dolduruldu, düzenlenebilir</span>}
          </div>
          <div className="grid-2">
            <div className="field ai-field">
              <label>Kategori</label>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Seçin</option>
                {[...new Set(cats.map((c) => c.sector))].map((sc) => (
                  <optgroup key={sc} label={sc}>
                    {cats
                      .filter((c) => c.sector === sc)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </div>
            <div className="field ai-field">
              <label>{optWord} · virgülle</label>
              <input value={colors} onChange={(e) => setColors(e.target.value)} placeholder={sector === "Mobilya" ? "Ceviz, Beyaz" : "Standart"} />
              {aiTag}
            </div>
          </div>
          <div className="field ai-field">
            <label>Başlık</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
            {aiTag}
          </div>
          <div className="field">
            <label>Açıklama</label>
            <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <label>Ürün özellikleri</label>
            <div className="stack" style={{ gap: 6 }}>
              {attrs.map((a, i) => (
                <div key={i} className="row" style={{ gap: 6 }}>
                  <input style={{ flex: "0 0 38%" }} value={a.k} placeholder="Özellik (ör. Menşei)" onChange={(e) => setAttrs(attrs.map((x, j) => (j === i ? { ...x, k: e.target.value } : x)))} />
                  <input value={a.v} placeholder="Değer" onChange={(e) => setAttrs(attrs.map((x, j) => (j === i ? { ...x, v: e.target.value } : x)))} />
                  <button type="button" className="btn btn-ghost btn-sm" aria-label="Özelliği sil" onClick={() => setAttrs(attrs.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </div>
              ))}
              <div>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAttrs([...attrs, { k: "", v: "" }])}>
                  + Özellik ekle
                </button>
              </div>
            </div>
          </div>

          <hr className="divider" />
          <div className="row">
            {(["SERI", "KOLI"] as const).map((t) => (
              <button key={t} type="button" className={`chip ${packType === t ? "active" : ""}`} onClick={() => setPackType(t)}>
                {t === "SERI" ? "Seri (beden dağılımı)" : "Paket / koli / kasa (sabit miktar)"}
              </button>
            ))}
            <span className="subtle num" style={{ marginLeft: "auto" }}>
              1 {pn} = {perPack} {u}
            </span>
          </div>
          {packType === "SERI" ? (
            <div className="size-grid">
              {orderedAssortment(Object.fromEntries(sizes.map((s) => [s.size, s.count]))).map(([size, count]) => (
                <span key={size} className="size-cell">
                  <strong style={{ fontSize: 13 }}>{size}</strong>
                  <input
                    type="number"
                    min={0}
                    value={count}
                    onChange={(e) => setSizes(sizes.map((s) => (s.size === size ? { ...s, count: Number(e.target.value) } : s)))}
                  />
                </span>
              ))}
            </div>
          ) : (
            <div className="grid-2" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Fiyat birimi</label>
                <select value={unit} onChange={(e) => setUnit(e.target.value as Unit)}>
                  {UNITS.map((x) => (
                    <option key={x} value={x}>{x}</option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>Paket adı</label>
                <select value={packName} onChange={(e) => setPackName(e.target.value)}>
                  {[...new Set([packName, ...PACK_NAMES])].map((x) => (
                    <option key={x} value={x}>{x}</option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label>1 {packName} içi ({unit})</label>
                <input type="number" min={1} value={pieces} onChange={(e) => setPieces(Number(e.target.value))} />
              </div>
            </div>
          )}
          <div className="grid-2">
            <div className="field">
              <label>Minimum sipariş ({pn})</label>
              <input type="number" min={1} value={moq} onChange={(e) => setMoq(Number(e.target.value))} />
            </div>
            <div className="field">
              <label>Seçenek başına stok ({pn})</label>
              <input type="number" min={0} value={stock} onChange={(e) => setStock(Number(e.target.value))} />
            </div>
          </div>
          <div>
            <label>Kademeli {u} fiyatı (₺, KDV hariç)</label>
            <table>
              <tbody>
                {tiers.map((t, i) => (
                  <tr key={i}>
                    <td style={{ width: "45%" }}>
                      <input type="number" min={1} value={t.minPacks} onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, minPacks: Number(e.target.value) } : x)))} />
                    </td>
                    <td className="subtle">+ {pn}</td>
                    <td>
                      <input inputMode="decimal" value={t.tl} placeholder="₺" onChange={(e) => setTiers(tiers.map((x, j) => (j === i ? { ...x, tl: e.target.value } : x)))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ErrorBox error={error} />
          {created ? (
            <div className="alert alert-ok row-between">
              <span>“{created.title}” yayında.</span>
              <Link href={`/urun/${created.id}`} className="btn btn-sm">
                İlanı gör
              </Link>
            </div>
          ) : (
            <button className="btn btn-primary btn-lg btn-block" disabled={saving || !categoryId || title.length < 5} onClick={save}>
              {saving ? "Yayınlanıyor…" : "İlanı yayınla"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function StudioPage() {
  return (
    <RequireRole roles={["SELLER"]}>
      <Studio />
    </RequireRole>
  );
}

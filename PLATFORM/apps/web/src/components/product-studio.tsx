"use client";

import { orderedAssortment, tlToKurus } from "@tedarikhub/shared";
import Link from "next/link";
import { useEffect, useState } from "react";
import { downscaleImage, ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";


type Unit = "adet" | "kg" | "litre" | "metre" | "paket";
const UNITS: Unit[] = ["adet", "kg", "litre", "metre", "paket"];
// Mobilya ve hırdavatta satış paketi (beden serisi giyim içindi, burada kullanılmaz)
const PACK_NAMES = ["koli", "kutu", "paket", "takım", "palet", "makara", "rulo"];
const DEFAULT_ATTRS = [
  { k: "Malzeme", v: "" },
  { k: "Menşei", v: "" },
];

/** Fotoğraftan tek ürün: satıcı fotoğrafı yükler, bilgileri girer ve yayınlar. Ürün ekle sayfasında “Fotoğraftan ürün” seçilince açılır. */
export function ProductStudio() {
  const [cats, setCats] = useState<{ id: string; name: string; sector: string }[]>([]);
  const [photo, setPhoto] = useState<string | null>(null);
  const [thumb, setThumb] = useState<string | null>(null);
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
  const [packType, setPackType] = useState<"SERI" | "KOLI">("KOLI");
  const [sizes, setSizes] = useState<{ size: string; count: number }[]>([
    { size: "S", count: 1 },
    { size: "M", count: 2 },
    { size: "L", count: 2 },
    { size: "XL", count: 1 },
  ]);
  const [pieces, setPieces] = useState(1);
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
    setCreated(null);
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

  const hasPrice = tiers.some((t) => Number(t.tl.replace(",", ".")) > 0);
  const missing = [!categoryId && "kategori", title.length < 5 && "başlık", !hasPrice && "en az bir fiyat"].filter(Boolean);
  const sector = cats.find((c) => c.id === categoryId)?.sector;
  const optWord = sector === "Mobilya" ? "Renk / ahşap tonu" : "Seçenekler (renk, ölçü, kaplama)";
  const u = packType === "SERI" ? "adet" : unit;
  const pn = packType === "SERI" ? "seri" : packName;

  return (
    <div className="stack-lg">
      <div className="layout-detail">
        <div className="stack">
          <label className="dropzone">
            <input type="file" accept="image/*" onChange={(e) => e.target.files?.[0] && onPhoto(e.target.files[0])} />
            {photo ? (
              <>
                <img src={photo} alt="Ürün fotoğrafı" />
              </>
            ) : (
              <div className="stack" style={{ maxWidth: 300 }}>
                <div className="eyebrow">Adım 1</div>
                <h3 style={{ margin: 0 }}>Ürünün fotoğrafını bırak</h3>
                <span className="subtle">Sandalye, koltuk, dolap, menteşe, el aleti… Telefon fotoğrafı yeter; tarayıcıda küçültülür.</span>
              </div>
            )}
          </label>
        </div>

        <div className="card stack">
          <div className="row-between">
            <span className="eyebrow">Adım 2 · Ürün bilgileri</span>
          </div>
          <div className="grid-2">
            <div className="field">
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
            <div className="field">
              <label>{optWord} · virgülle</label>
              <input value={colors} onChange={(e) => setColors(e.target.value)} placeholder={sector === "Mobilya" ? "Ceviz, Beyaz" : "Standart"} />
            </div>
          </div>
          <div className="field">
            <label>Başlık</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} />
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
            <span className="eyebrow">Satış paketi</span>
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
            <>
            {missing.length > 0 && <span className="subtle">Yayınlamak için eksik: {missing.join(", ")}</span>}
            <button className="btn btn-primary btn-lg btn-block" disabled={saving || !categoryId || title.length < 5 || !hasPrice} onClick={save}>
              {saving ? "Yayınlanıyor…" : "İlanı yayınla"}
            </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}


"use client";

import { formatTL, packLabel } from "@tedarikhub/shared";
import Link from "next/link";
import { useState } from "react";
import { fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface SellerProduct {
  id: string;
  title: string;
  status: "DRAFT" | "ACTIVE" | "PASSIVE";
  packType: string;
  piecesPerPack: number;
  assortment: Record<string, number> | null;
  unit: string;
  packName: string | null;
  moqPacks: number;
  priceConfirmedAt: string;
  sampleAvailable?: boolean;
  samplePrice?: number | null;
  dropshipAvailable?: boolean;
  leadTimeDays?: number;
  variants: { id: string; color: string; stockPacks: number }[];
  tiers: { minPacks: number; unitPrice: number }[];
}

const STATUS: Record<SellerProduct["status"], { label: string; tone: string }> = {
  ACTIVE: { label: "Yayında", tone: "badge-ok" },
  DRAFT: { label: "Taslak", tone: "badge-warn" },
  PASSIVE: { label: "Pasif", tone: "" },
};
const DAY = 86_400_000;

function StockEditor({ p, onSaved }: { p: SellerProduct; onSaved: () => void }) {
  const [vals, setVals] = useState<Record<string, number>>(Object.fromEntries(p.variants.map((v) => [v.id, v.stockPacks])));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/seller/products/${p.id}`, { method: "PATCH", body: { variants: Object.entries(vals).map(([id, stockPacks]) => ({ id, stockPacks })) } });
      onSaved();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="size-grid">
        {p.variants.map((v) => (
          <label key={v.id} className="size-cell" style={{ margin: 0 }}>
            {v.color}
            <input
              type="number"
              min={0}
              value={vals[v.id]}
              onChange={(e) => setVals({ ...vals, [v.id]: Math.max(0, Number(e.target.value) || 0) })}
              aria-label={`${v.color} stok (paket)`}
            />
          </label>
        ))}
      </div>
      <ErrorBox error={error} />
      <div><button className="btn btn-sm btn-primary" disabled={busy} onClick={save}>{busy ? "Kaydediliyor…" : "Stoğu kaydet"}</button></div>
    </div>
  );
}

export default function SellerProducts() {
  const { data, error, reload } = useLoad<SellerProduct[]>("/seller/products");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const now = Date.now();
  const isStale = (p: SellerProduct) => p.status === "ACTIVE" && now - new Date(p.priceConfirmedAt).getTime() > 30 * DAY;
  const stale = data?.filter(isStale).length ?? 0;

  const confirm = async () => {
    setBusy(true);
    setMsg(null);
    setActionErr(null);
    try {
      const r = await api<{ confirmed: number }>("/seller/products/confirm-prices", { method: "POST", body: {} });
      setMsg(`${r.confirmed} yayındaki ürünün fiyat ve stoğu güncel olarak teyit edildi.`);
      reload();
    } catch (e) {
      setActionErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <PageHead eyebrow="Firmam · Katalog" title="Ürünlerim" accent="vitrin">
        <button className="btn" disabled={busy || !data?.length} onClick={confirm}>
          {busy ? "Teyit ediliyor…" : "Fiyatları ve stokları teyit et"}
        </button>
        <Link className="btn btn-primary" href="/satici/urun-ekle?yol=foto">Ürün ekle</Link>
        <Link className="btn" href="/satici/urun-ekle?yol=katalog">Katalog aktar</Link>
      </PageHead>
      <p className="muted" style={{ maxWidth: "72ch" }}>
        30 gün boyunca teyit edilmeyen ürünler aramada geriye düşer, 60 günde pasife alınır. Fiyatlarınız değişmediyse tek tıkla teyit edin;
        stok düzenlediğinizde ürün de teyit edilmiş sayılır.
      </p>
      {stale > 0 && <div className="alert alert-warn">{stale} ürün için fiyat teyidi gerekli.</div>}
      {msg && <div className="alert alert-ok">{msg}</div>}
      <ErrorBox error={error ?? actionErr} />
      {!data && !error && <div className="empty">Yükleniyor…</div>}
      {data && data.length === 0 && (
        <div className="card empty stack">
          <p>Henüz ürününüz yok. Fotoğrafını yükleyin, başlık, özellik ve seri dağılımını AI doldursun.</p>
          <div><Link className="btn btn-primary" href="/satici/urun-ekle">İlk ürünü ekle</Link></div>
        </div>
      )}
      {data && data.length > 0 && (
        <div className="card" style={{ padding: 0 }}>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Ürün</th>
                  <th>Stok (paket)</th>
                  <th>Kademe fiyatları</th>
                  <th>Durum</th>
                  <th>Fiyat teyidi</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.map((p) => (
                  <tr key={p.id} style={{ verticalAlign: "top" }}>
                    <td style={{ maxWidth: 260 }}>
                      <div style={{ fontWeight: 600 }}>{p.title}</div>
                      <div className="subtle">{packLabel(p)} · MOQ <span className="num">{p.moqPacks}</span></div>
                      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                        {p.leadTimeDays != null && <span className="badge">{p.leadTimeDays} iş gününde sevk</span>}
                        {p.sampleAvailable && <span className="badge badge-info">Numune{p.samplePrice ? ` ${formatTL(p.samplePrice)}` : ""}</span>}
                        {p.dropshipAvailable && <span className="badge badge-info">Tek adet gönderim</span>}
                      </div>
                    </td>
                    <td>
                      {editing === p.id ? (
                        <StockEditor p={p} onSaved={() => { setEditing(null); reload(); }} />
                      ) : (
                        <div className="stack" style={{ gap: 2 }}>
                          {p.variants.map((v) => (
                            <div key={v.id} className="row-between" style={{ gap: 16 }}>
                              <span className="muted">{v.color}</span>
                              <span className={`num ${v.stockPacks <= 3 ? "badge badge-warn" : ""}`}>{v.stockPacks}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>
                      {p.tiers.map((t) => (
                        <div key={t.minPacks} className="num subtle">
                          {t.minPacks}+ → <strong style={{ color: "var(--ink)" }}>{formatTL(t.unitPrice)}</strong>/{p.unit}
                        </div>
                      ))}
                    </td>
                    <td><span className={`badge ${STATUS[p.status].tone}`}>{STATUS[p.status].label}</span></td>
                    <td>
                      {isStale(p) ? <span className="badge badge-danger">Fiyat teyidi gerekli</span> : <span className="badge badge-ok">Güncel</span>}
                      <div className="subtle num">{fmtDate(p.priceConfirmedAt)}</div>
                    </td>
                    <td className="r">
                      {editing !== p.id && <button className="btn btn-sm" onClick={() => setEditing(p.id)}>Stoğu düzenle</button>}
                      {editing === p.id && <button className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Vazgeç</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { formatTL, tlToKurus } from "@tedarikhub/shared";
import Link from "next/link";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { fmtDate, PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox, RequireRole } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { RFQ_STATUS, RFQ_UNITS, type Category, type MyRfq } from "./shared";

function RfqForm({ onCreated }: { onCreated: () => void }) {
  const { data: cats } = useLoad<Category[]>("/categories");
  const [title, setTitle] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState<(typeof RFQ_UNITS)[number]>("adet");
  const [target, setTarget] = useState("");
  const [city, setCity] = useState("");
  const [neededBy, setNeededBy] = useState("");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  // Ürün sayfasından "Teklif iste" ile gelindiyse başlık ve kategori dolu gelir
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const t = sp.get("baslik");
    if (t) setTitle(t.slice(0, 140));
  }, []);
  useEffect(() => {
    const slug = new URLSearchParams(window.location.search).get("kategori");
    const c = slug && cats?.find((x) => x.slug === slug);
    if (c) setCategoryId(c.id);
  }, [cats]);

  const groups = useMemo(() => {
    const m = new Map<string, Category[]>();
    for (const c of cats ?? []) m.set(c.sector, [...(m.get(c.sector) ?? []), c]);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "tr"));
  }, [cats]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setDone(false);
    const qty = Number(quantity);
    if (title.trim().length < 5) return setError("Başlık en az 5 karakter olmalı.");
    if (!Number.isInteger(qty) || qty <= 0) return setError("Miktar pozitif bir tam sayı olmalı.");
    const targetNum = target.trim() ? Number(target.replace(",", ".")) : null;
    if (targetNum !== null && (!Number.isFinite(targetNum) || targetNum <= 0)) return setError("Hedef fiyat geçersiz.");
    setBusy(true);
    try {
      await api("/rfqs", {
        body: {
          title: title.trim(),
          description: description.trim() || undefined,
          categoryId: categoryId || undefined,
          quantity: qty,
          unit,
          targetUnitPrice: targetNum !== null ? tlToKurus(targetNum) : undefined,
          deliveryCity: city.trim() || undefined,
          neededBy: neededBy || undefined,
        },
      });
      setTitle("");
      setCategoryId("");
      setQuantity("");
      setTarget("");
      setCity("");
      setNeededBy("");
      setDescription("");
      setDone(true);
      onCreated();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <h3 style={{ margin: 0 }}>Yeni talep</h3>
      <div className="field">
        <label htmlFor="rfq-title">Ürün / başlık</label>
        <input id="rfq-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="Örn. Oversize pamuklu tişört, logo baskılı" required />
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="rfq-cat">Kategori</label>
          <select id="rfq-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Kategori seçin (isteğe bağlı)</option>
            {groups.map(([sector, list]) => (
              <optgroup key={sector} label={sector}>
                {list.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
        <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
          <div className="field" style={{ flex: 2 }}>
            <label htmlFor="rfq-qty">Miktar</label>
            <input id="rfq-qty" type="number" min={1} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} required />
          </div>
          <div className="field" style={{ flex: 1 }}>
            <label htmlFor="rfq-unit">Birim</label>
            <select id="rfq-unit" value={unit} onChange={(e) => setUnit(e.target.value as typeof unit)}>
              {RFQ_UNITS.map((u) => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>
        </div>
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="rfq-target">Hedef birim fiyat (TL, KDV hariç)</label>
          <input id="rfq-target" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="İsteğe bağlı" />
        </div>
        <div className="field">
          <label htmlFor="rfq-city">Teslim şehri</label>
          <input id="rfq-city" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Örn. İzmir" />
        </div>
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="rfq-date">Termin tarihi</label>
          <input id="rfq-date" type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="rfq-desc">Açıklama</label>
        <textarea id="rfq-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Malzeme, gramaj, renk, baskı, paketleme gibi detaylar" />
      </div>
      <ErrorBox error={error} />
      {done && <div className="alert alert-ok">Talebiniz yayınlandı. İlgili satıcılar teklif verdikçe aşağıda göreceksiniz.</div>}
      <div>
        <button className="btn btn-primary" disabled={busy}>{busy ? "Gönderiliyor…" : "Talebi yayınla"}</button>
      </div>
    </form>
  );
}

function BuyerRfqs() {
  const { data, error, reload } = useLoad<MyRfq[]>("/rfqs/mine");
  return (
    <div className="stack">
      <PageHead eyebrow="Hesabım · Alımlar" title="Teklif" accent="talepleri" />
      <p className="subtle">Bir kez yaz, ilgili satıcılar teklif versin. Teklifleri fiyat ve termine göre karşılaştırıp en uygununu seçin.</p>
      <RfqForm onCreated={reload} />
      <ErrorBox error={error} />
      <h3 style={{ margin: "8px 0 0" }}>Taleplerim</h3>
      {!data && !error && <div className="empty">Yükleniyor…</div>}
      {data && data.length === 0 && <div className="card empty">Henüz talep oluşturmadınız.</div>}
      {data && data.length > 0 && (
        <div className="card" style={{ overflowX: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Talep</th>
                <th>Durum</th>
                <th className="r">Miktar</th>
                <th className="r">Teklif</th>
                <th className="r">En iyi fiyat</th>
                <th>Tarih</th>
              </tr>
            </thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/hesabim/teklifler/${r.id}`} style={{ fontWeight: 600 }}>{r.title}</Link>
                    {r.category && <div className="subtle">{r.category.name}</div>}
                  </td>
                  <td><span className={`badge ${RFQ_STATUS[r.status].tone}`}>{RFQ_STATUS[r.status].label}</span></td>
                  <td className="r num">{r.quantity.toLocaleString("tr-TR")} {r.unit}</td>
                  <td className="r num">{r.quoteCount}</td>
                  <td className="r num">{r.bestUnitPrice !== null ? formatTL(r.bestUnitPrice) : "—"}</td>
                  <td className="subtle">{fmtDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <RequireRole roles={["BUYER"]}>
      <BuyerRfqs />
    </RequireRole>
  );
}

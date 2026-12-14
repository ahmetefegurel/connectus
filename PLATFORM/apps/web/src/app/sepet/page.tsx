"use client";

import { formatTL, type PaymentMethod } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ErrorBox } from "@/components/ui";
import { VadeOfferCard, type VadeChoice } from "@/components/vade";
import { api, errMsg } from "@/lib/api";
import { useAuth, useCart, type CartLine } from "@/lib/store";
import { PartnerTag } from "@/lib/partners";

interface Quote {
  sellers: {
    sellerId: string;
    sellerName: string;
    lines: { variantId: string; title: string; color: string; packs: number; pieces: number; unitPrice: number; net: number; vat: number; gross: number }[];
    totals: { net: number; vat: number; gross: number };
  }[];
  totals: { net: number; vat: number; gross: number };
  charge: { goodsGross: number; installmentFee: number; total: number; installments: number };
}

export default function CartPage() {
  const { me } = useAuth();
  const cart = useCart();
  const router = useRouter();
  const [method, setMethod] = useState<PaymentMethod>("BANK_TRANSFER");
  const [installments, setInstallments] = useState(3);
  const [rates, setRates] = useState<Record<string, number>>({});
  const [quote, setQuote] = useState<Quote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [vade, setVade] = useState<VadeChoice | null>(null);
  const [addr, setAddr] = useState({ fullName: "", phone: "", city: "", district: "", line: "" });

  const items = useMemo(() => cart.lines.map((l) => ({ variantId: l.variantId, packs: l.packs })), [cart.lines]);
  const isBuyer = me?.org.type === "BUYER";

  useEffect(() => {
    api("/meta/payment-options").then((r) => setRates(r.installmentRates)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!isBuyer || items.length === 0) {
      setQuote(null);
      return;
    }
    api<Quote>("/checkout/quote", { body: { items, method, installments: method === "CARD_INSTALLMENT" ? installments : 1 } })
      .then((q) => {
        setQuote(q);
        setError(null);
      })
      .catch((e) => {
        setQuote(null);
        setError(errMsg(e));
      });
  }, [items, method, installments, isBuyer]);

  // Vadeli alım taksitle birleşmez: vade açılınca taksit seçiliyse havaleye geç
  useEffect(() => {
    if (vade && method === "CARD_INSTALLMENT") setMethod("BANK_TRANSFER");
  }, [vade, method]);

  useEffect(() => {
    if (me && !addr.fullName) setAddr((a) => ({ ...a, fullName: me.user.fullName, city: me.org.city }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me]);

  if (cart.lines.length === 0) {
    return (
      <div className="card empty">
        <p>Sepetiniz boş.</p>
        <Link className="btn btn-primary" href="/">
          Ürünlere göz at
        </Link>
      </div>
    );
  }

  const bySeller = cart.lines.reduce<Record<string, CartLine[]>>((acc, l) => {
    (acc[l.sellerId] ??= []).push(l);
    return acc;
  }, {});

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api("/checkout", {
        body: {
          items,
          method,
          installments: method === "CARD_INSTALLMENT" ? installments : 1,
          shippingAddress: addr,
          ...(vade ? { vade: { days: vade.days } } : {}),
        },
      });
      cart.clear();
      if (r.paid) {
        // Sepetin tamamı vadeye alındı: ödenecek bir şey yok, sipariş kesinleşti
        router.push(`/hesabim/vadeler?yeni=${r.checkoutId}`);
        return;
      }
      const sp = new URLSearchParams({ total: String(r.charge.total) });
      if (r.virtualIban) sp.set("iban", r.virtualIban);
      if (r.vade) {
        sp.set("vade", String(r.vade.days));
        sp.set("financed", String(r.financed));
      }
      router.push(`/odeme/${r.checkoutId}?${sp}`);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  };

  const addrValid = addr.fullName && addr.phone.length >= 10 && addr.city && addr.district && addr.line.length >= 5;

  return (
    <div className="layout-cart">
      <div className="stack">
        <h1>Sepet</h1>
        {Object.entries(bySeller).map(([sellerId, lines]) => {
          const q = quote?.sellers.find((s) => s.sellerId === sellerId);
          return (
            <div className="card" key={sellerId}>
              <div className="row-between">
                <strong>{lines[0]!.sellerName}</strong>
                <span className="subtle">Ayrı sipariş ve fatura olarak oluşturulur</span>
              </div>
              <table style={{ marginTop: 8 }}>
                <thead>
                  <tr>
                    <th>Ürün</th>
                    <th className="r">Miktar</th>
                    <th className="r">Adet fiyatı</th>
                    <th className="r">Tutar (KDV dahil)</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => {
                    const ql = q?.lines.find((x) => x.variantId === l.variantId);
                    return (
                      <tr key={l.variantId}>
                        <td>
                          <Link href={`/urun/${l.productId}`}>
                            <strong>{l.title}</strong>
                          </Link>
                          <div className="subtle">
                            {l.color} · {l.packLabel}
                          </div>
                        </td>
                        <td className="r num">
                          {l.packs} paket
                          {ql && <div className="subtle">{ql.pieces} adet</div>}
                        </td>
                        <td className="r num">{ql ? formatTL(ql.unitPrice) : "—"}</td>
                        <td className="r num">{ql ? formatTL(ql.gross) : "—"}</td>
                        <td className="r">
                          <button className="btn btn-ghost btn-sm" onClick={() => cart.remove(l.variantId)}>
                            Kaldır
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })}

        {isBuyer && <VadeOfferCard items={items} onChange={setVade} />}

        {isBuyer && (
          <div className="card">
            <h3>Teslimat adresi</h3>
            <div className="grid-2">
              <div className="field">
                <label>Teslim alacak kişi</label>
                <input value={addr.fullName} onChange={(e) => setAddr({ ...addr, fullName: e.target.value })} />
              </div>
              <div className="field">
                <label>Telefon</label>
                <input value={addr.phone} inputMode="tel" onChange={(e) => setAddr({ ...addr, phone: e.target.value })} />
              </div>
              <div className="field">
                <label>İl</label>
                <input value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} />
              </div>
              <div className="field">
                <label>İlçe</label>
                <input value={addr.district} onChange={(e) => setAddr({ ...addr, district: e.target.value })} />
              </div>
            </div>
            <div className="field">
              <label>Açık adres</label>
              <input value={addr.line} onChange={(e) => setAddr({ ...addr, line: e.target.value })} />
            </div>
          </div>
        )}
      </div>

      <div className="stack" style={{ position: "sticky", top: 84 }}>
        {!me ? (
          <div className="card">
            <p>Sipariş vermek için giriş yapın.</p>
            <Link href="/giris" className="btn btn-primary btn-block">
              Giriş yap
            </Link>
          </div>
        ) : !isBuyer ? (
          <div className="alert alert-warn">Sipariş yalnızca alıcı hesaplarıyla verilebilir.</div>
        ) : (
          <div className="card stack">
            <h3 style={{ margin: 0 }}>Ödeme yöntemi</h3>
            <label className={`option ${method === "BANK_TRANSFER" ? "selected" : ""}`}>
              <input type="radio" checked={method === "BANK_TRANSFER"} onChange={() => setMethod("BANK_TRANSFER")} />
              <span>
                <strong>Havale / EFT</strong>
                <div className="subtle">Ödeme kuruluşunun<PartnerTag kind="payment" /> size özel havuz IBAN’ına. Ek ücret yok.</div>
              </span>
            </label>
            <label className={`option ${method === "CARD" ? "selected" : ""}`}>
              <input type="radio" checked={method === "CARD"} onChange={() => setMethod("CARD")} />
              <span>
                <strong>Kredi / banka kartı, tek çekim</strong>
                <div className="subtle">3D Secure ile. Ek ücret yok.</div>
              </span>
            </label>
            <label className={`option ${method === "CARD_INSTALLMENT" ? "selected" : ""} ${vade ? "disabled" : ""}`}>
              <input type="radio" disabled={!!vade} checked={method === "CARD_INSTALLMENT"} onChange={() => setMethod("CARD_INSTALLMENT")} />
              <span style={{ flex: 1 }}>
                <strong>Ticari kart ile taksit</strong>
                <div className="subtle">{vade ? "Vadeli ödemeyle birlikte kullanılamaz." : "Vade farkı aşağıda açıkça gösterilir."}</div>
                {method === "CARD_INSTALLMENT" && (
                  <select style={{ marginTop: 8 }} value={installments} onChange={(e) => setInstallments(Number(e.target.value))}>
                    {Object.entries(rates).map(([n, bps]) => (
                      <option key={n} value={n}>
                        {n} taksit (vade farkı %{(bps / 100).toFixed(2)})
                      </option>
                    ))}
                  </select>
                )}
              </span>
            </label>

            <hr className="divider" style={{ margin: 0 }} />
            {quote ? (
              <table>
                <tbody>
                  <tr>
                    <td className="muted">Ara toplam (KDV hariç)</td>
                    <td className="r num">{formatTL(quote.totals.net)}</td>
                  </tr>
                  <tr>
                    <td className="muted">KDV</td>
                    <td className="r num">{formatTL(quote.totals.vat)}</td>
                  </tr>
                  {quote.charge.installmentFee > 0 && (
                    <tr>
                      <td className="muted">Taksit vade farkı ({quote.charge.installments} taksit)</td>
                      <td className="r num">{formatTL(quote.charge.installmentFee)}</td>
                    </tr>
                  )}
                  {vade && (
                    <>
                      <tr>
                        <td className="muted">Sipariş toplamı (KDV dahil)</td>
                        <td className="r num">{formatTL(quote.totals.gross)}</td>
                      </tr>
                      <tr>
                        <td className="muted">
                          Vadeye alınan
                          <div className="subtle">
                            {vade.days} gün sonra vade farkıyla <span className="num">{formatTL(vade.dueTotal)}</span>
                          </div>
                        </td>
                        <td className="r num">−{formatTL(vade.financed)}</td>
                      </tr>
                    </>
                  )}
                  <tr>
                    <td>
                      <strong>{vade ? "Şimdi ödenecek" : "Ödenecek tutar"}</strong>
                      {quote.charge.installments > 1 && (
                        <div className="subtle">
                          {quote.charge.installments} × {formatTL(Math.round(quote.charge.total / quote.charge.installments))}
                        </div>
                      )}
                    </td>
                    <td className="r price num">{formatTL(vade ? vade.payNow : quote.charge.total)}</td>
                  </tr>
                </tbody>
              </table>
            ) : (
              !error && <div className="subtle">Hesaplanıyor…</div>
            )}
            <ErrorBox error={error} />
            <button className="btn btn-accent btn-lg btn-block" disabled={!quote || !addrValid || busy} onClick={submit}>
              {busy ? "Sipariş oluşturuluyor…" : vade && vade.payNow === 0 ? "Vadeli siparişi onayla" : "Güvenli ödemeye geç"}
            </button>
            {!addrValid && <div className="subtle">Teslimat adresini doldurun.</div>}
            <div className="subtle">
              Ödemeniz lisanslı ödeme kuruluşunda<PartnerTag kind="payment" /> bloke tutulur, teslim onayınızdan sonra satıcıya aktarılır. Satıcı faturası
              e-Fatura/e-Arşiv olarak kesilir.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { formatTL, type PaymentMethod } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";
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
  /** Ödeme butonuna eksik adresle basıldı: eksik alanlar kırmızı gösterilir */
  const [showMissing, setShowMissing] = useState(false);
  /** Kullanıcının dokunup çıktığı alanlar: durumları (kırmızı/yeşil) o andan itibaren gösterilir */
  const [touched, setTouched] = useState<Record<string, boolean>>({});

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

  // Teslimat adresi: hangi alan eksik (ödeme butonu bunu söyler ve ilk eksiğe götürür)
  const ADDR_FIELDS: { key: keyof typeof addr; label: string; ok: (v: string) => boolean }[] = [
    { key: "fullName", label: "Teslim alacak kişi", ok: (v) => v.trim().length > 1 },
    { key: "phone", label: "Telefon", ok: (v) => v.replace(/\D/g, "").length >= 10 },
    { key: "city", label: "İl", ok: (v) => v.trim().length > 1 },
    { key: "district", label: "İlçe", ok: (v) => v.trim().length > 1 },
    { key: "line", label: "Açık adres", ok: (v) => v.trim().length >= 5 },
  ];
  const missing = ADDR_FIELDS.filter((f) => !f.ok(addr[f.key]));
  const addrValid = missing.length === 0;
  const isMissing = (k: keyof typeof addr) => (showMissing || touched[k]) && missing.some((m) => m.key === k);
  const isValid = (k: keyof typeof addr) => (showMissing || touched[k] || addrValid) && !missing.some((m) => m.key === k);
  const goToAddress = () => {
    setShowMissing(true);
    const first = missing[0];
    const el = first && document.getElementById(`addr-${first.key}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => (el as HTMLInputElement | null)?.focus({ preventScroll: true }), 350);
  };
  const payAmount = quote ? (vade ? vade.payNow : quote.charge.total) : null;

  const field = (k: keyof typeof addr, label: string, extra: { inputMode?: "tel"; placeholder?: string; wide?: boolean } = {}) => (
    <div className={`field addr-field${isMissing(k) ? " missing" : isValid(k) ? " valid" : ""}`} style={extra.wide ? { gridColumn: "1 / -1" } : undefined}>
      <label htmlFor={`addr-${k}`}>
        {label} <span className="req" aria-hidden>*</span>
        {isMissing(k) && <span className="field-state bad">Eksik</span>}
        {isValid(k) && (
          <span className="field-state good">
            <Icon name="check" size={12} />
          </span>
        )}
      </label>
      <input
        id={`addr-${k}`}
        value={addr[k]}
        inputMode={extra.inputMode}
        placeholder={extra.placeholder}
        onChange={(e) => setAddr({ ...addr, [k]: e.target.value })}
        onBlur={() => setTouched((t) => ({ ...t, [k]: true }))}
        aria-invalid={isMissing(k)}
      />
    </div>
  );

  return (
    <div className="layout-cart checkout">
      <div className="stack">
        <h1>Sepet</h1>

        <StepHead n={1} title="Ürünler" hint={`${Object.keys(bySeller).length} satıcı · her satıcıya ayrı sipariş ve fatura`} />
        {Object.entries(bySeller).map(([sellerId, lines]) => {
          const q = quote?.sellers.find((s) => s.sellerId === sellerId);
          return (
            <div className="card seller-card" key={sellerId}>
              <div className="row-between">
                <strong className="row" style={{ gap: 8 }}>
                  <Icon name="store" size={18} />
                  {lines[0]!.sellerName}
                </strong>
                {q && <span className="num seller-total">{formatTL(q.totals.gross)}</span>}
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
                          <button className="btn-remove" onClick={() => cart.remove(l.variantId)} aria-label={`${l.title} ürününü sepetten kaldır`}>
                            <Icon name="close" size={14} />
                            <span className="lbl">Kaldır</span>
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

        {isBuyer && (
          <>
            <StepHead
              n={2}
              title="Teslimat adresi"
              state={addrValid ? "good" : "bad"}
              hint={addrValid ? <span className="addr-status good"><Icon name="check" size={14} /> Tamam</span> : <span className="addr-status bad">{missing.length} alan eksik</span>}
            />
            <div className={`card address-card ${addrValid ? "good" : "bad"}`} id="teslimat">
              <div className="grid-2">
                {field("fullName", "Teslim alacak kişi")}
                {field("phone", "Telefon", { inputMode: "tel", placeholder: "05xx xxx xx xx" })}
                {field("city", "İl")}
                {field("district", "İlçe")}
                {field("line", "Açık adres", { wide: true, placeholder: "Mahalle, cadde, bina no, kapı no" })}
              </div>
            </div>

            <StepHead n={3} title="Vadeli alım" hint="İsteğe bağlı" />
            <VadeOfferCard items={items} onChange={setVade} />
          </>
        )}
      </div>

      <div className="stack checkout-side">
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
          <div className="card stack pay-card" id="odeme">
            <StepHead n={4} title="Ödeme" />
            <fieldset className="choice-group" aria-label="Ödeme yöntemi">
              <legend className="eyebrow">Ödeme yöntemi · birini seçin</legend>
              <Choice name="method" icon="bank" checked={method === "BANK_TRANSFER"} onSelect={() => setMethod("BANK_TRANSFER")} title="Havale / EFT" tag="Ek ücret yok">
                Ödeme kuruluşunun<PartnerTag kind="payment" /> size özel IBAN&apos;ına
              </Choice>
              <Choice name="method" icon="card" checked={method === "CARD"} onSelect={() => setMethod("CARD")} title="Kart, tek çekim" tag="Ek ücret yok">
                Kredi ya da banka kartı, 3D Secure
              </Choice>
              <Choice
                name="method"
                icon="chart"
                checked={method === "CARD_INSTALLMENT"}
                disabled={!!vade}
                onSelect={() => setMethod("CARD_INSTALLMENT")}
                title="Ticari kart ile taksit"
                tag={vade ? "Vadeyle kullanılamaz" : "Vade farkı var"}
              >
                {vade ? "Vadeli ödeme açıkken taksit seçilemez." : "Vade farkı özet tabloda ayrı satırda gösterilir."}
                {method === "CARD_INSTALLMENT" && (
                  <select style={{ marginTop: 8 }} value={installments} onChange={(e) => setInstallments(Number(e.target.value))} onClick={(e) => e.stopPropagation()}>
                    {Object.entries(rates).map(([n, bps]) => (
                      <option key={n} value={n}>
                        {n} taksit (vade farkı %{(bps / 100).toFixed(2)})
                      </option>
                    ))}
                  </select>
                )}
              </Choice>
            </fieldset>

            {quote ? (
              <table className="pay-summary">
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
                      <tr className="vade-row">
                        <td>
                          Vadeye alınan
                          <div className="subtle">
                            {vade.days} gün sonra vade farkıyla <span className="num">{formatTL(vade.dueTotal)}</span>
                          </div>
                        </td>
                        <td className="r num">−{formatTL(vade.financed)}</td>
                      </tr>
                    </>
                  )}
                  <tr className="pay-total">
                    <td>
                      <strong>{vade ? "Şimdi ödenecek" : "Ödenecek tutar"}</strong>
                      {quote.charge.installments > 1 && (
                        <div className="subtle">
                          {quote.charge.installments} × {formatTL(Math.round(quote.charge.total / quote.charge.installments))}
                        </div>
                      )}
                    </td>
                    <td className="r price num">{formatTL(payAmount ?? 0)}</td>
                  </tr>
                </tbody>
              </table>
            ) : (
              !error && <div className="subtle">Hesaplanıyor…</div>
            )}
            <ErrorBox error={error} />

            {addrValid && (
              <div className="addr-line good">
                <Icon name="check" size={16} />
                <span>Teslimat adresi</span>
                <strong>Tamam</strong>
              </div>
            )}
            {!addrValid ? (
              <>
                <button className="cta-todo" onClick={goToAddress} disabled={!quote}>
                  <Icon name="pin" size={18} />
                  Önce teslimat adresini tamamlayın
                </button>
                <div className="cta-why">Eksik: {missing.map((m) => m.label).join(", ")}</div>
              </>
            ) : (
              <button className="btn btn-accent btn-lg btn-block cta-pay" disabled={!quote || busy} onClick={submit}>
                <Icon name="lock" size={18} />
                <span>{busy ? "Sipariş oluşturuluyor…" : vade && vade.payNow === 0 ? "Vadeli siparişi onayla" : "Güvenli ödemeye geç"}</span>
                {!busy && payAmount != null && payAmount > 0 && <span className="cta-amount num">{formatTL(payAmount)}</span>}
              </button>
            )}
            <div className="pay-trust subtle">
              <Icon name="shield" size={16} />
              <span>
                Ödemeniz lisanslı ödeme kuruluşunda<PartnerTag kind="payment" /> bloke tutulur, teslim onayınızdan sonra satıcıya aktarılır. Satıcı faturası e-Fatura/e-Arşiv olarak kesilir.
              </span>
            </div>
          </div>
        )}
      </div>

      {isBuyer && quote && (
        <div className="pay-bar" aria-hidden>
          <span>
            <span className={`addr-status ${addrValid ? "good" : "bad"}`}>{addrValid ? "✓ Adres tamam" : `Adres: ${missing.length} alan eksik`}</span>
            <strong className="num">{formatTL(payAmount ?? 0)}</strong>
          </span>
          <button
            className={`btn ${addrValid ? "btn-accent" : "btn-addr"}`}
            tabIndex={-1}
            onClick={() => (addrValid ? document.getElementById("odeme")?.scrollIntoView({ behavior: "smooth", block: "start" }) : goToAddress())}
          >
            {addrValid ? "Ödemeye geç" : "Adresi tamamla"}
          </button>
        </div>
      )}
    </div>
  );
}

/** Numaralı bölüm başlığı: sayfanın akışı (ürünler → adres → vade → ödeme) */
function StepHead({ n, title, hint, state }: { n: number; title: string; hint?: ReactNode; state?: "good" | "bad" }) {
  return (
    <div className={`step-h${state ? ` ${state}` : ""}`}>
      <span className="step-n" aria-hidden>
        {n}
      </span>
      <h2>{title}</h2>
      {hint && <span className="step-hint">{hint}</span>}
    </div>
  );
}

/** Tek seçimlik kutucuk (radyo): seçili olan koyu kenarlık, dolu nokta ve "Seçili" etiketiyle ayrışır */
function Choice({
  name,
  icon,
  title,
  tag,
  checked,
  disabled,
  onSelect,
  children,
}: {
  name: string;
  icon: IconName;
  title: string;
  tag?: string;
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children?: ReactNode;
}) {
  return (
    <label className={`choice${checked ? " on" : ""}${disabled ? " off" : ""}`}>
      <input className="choice-input" type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} />
      <span className="choice-dot" aria-hidden />
      <span className="choice-icon" aria-hidden>
        <Icon name={disabled ? "lock" : icon} size={20} />
      </span>
      <span className="choice-body">
        <span className="choice-title">
          <strong>{title}</strong>
          {checked ? <span className="choice-tag sel">Seçili</span> : tag ? <span className="choice-tag">{tag}</span> : null}
        </span>
        <span className="choice-sub">{children}</span>
      </span>
    </label>
  );
}

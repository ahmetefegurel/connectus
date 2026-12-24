"use client";

import { CONSENTS, detectTaxId, OPTIONAL_CONSENTS } from "@tedarikhub/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { takeReturn } from "@/lib/donus";
import { useAuth } from "@/lib/store";

/** Alıcı kaydı. Satıcılar saha ekibi / mobil uygulama üzerinden kaydolur. */
export default function RegisterPage() {
  const { setToken } = useAuth();
  const router = useRouter();
  const [f, setF] = useState({
    legalName: "",
    taxId: "",
    taxOffice: "",
    city: "",
    district: "",
    fullName: "",
    phone: "",
    email: "",
    password: "",
    kvkkConsent: false,
    termsAccepted: false,
  });
  // İsteğe bağlı açık rızalar: varsayılan kapalı (önceden işaretli kutu geçerli rıza sayılmaz)
  const [opt, setOpt] = useState<Record<string, boolean>>(Object.fromEntries(OPTIONAL_CONSENTS.map((k) => [k, false])));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  const taxType = f.taxId.length >= 10 ? detectTaxId(f.taxId) : null;

  return (
    <div className="card" style={{ maxWidth: 640, margin: "24px auto" }}>
      <h1>Toptancı alıcı hesabı</h1>
      <p className="muted">
        Al Götür yalnızca vergi levhalı işletmelere satış yapar (şirketler ve şahıs şirketleri). Son tüketici satışı yoktur.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const r = await api("/auth/register", { body: { ...f, orgType: "BUYER", consents: opt } });
            await setToken(r.token);
            router.push(takeReturn("BUYER") ?? "/");
          } catch (err) {
            setError(errMsg(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <h3 style={{ marginTop: 16 }}>Firma bilgileri</h3>
        <div className="field">
          <label>Ticari unvan</label>
          <input required value={f.legalName} onChange={set("legalName")} placeholder="Vergi levhasındaki unvan" />
        </div>
        <div className="grid-2">
          <div className="field">
            <label>VKN (10 hane) veya TCKN (şahıs şirketi, 11 hane)</label>
            <input required inputMode="numeric" maxLength={11} value={f.taxId} onChange={set("taxId")} />
            {f.taxId.length >= 10 && (
              <div className="subtle" style={{ color: taxType ? "var(--ok)" : "var(--danger)" }}>
                {taxType ? `Geçerli ${taxType}` : "Geçersiz numara"}
              </div>
            )}
          </div>
          <div className="field">
            <label>Vergi dairesi</label>
            <input required value={f.taxOffice} onChange={set("taxOffice")} />
          </div>
          <div className="field">
            <label>İl</label>
            <input required value={f.city} onChange={set("city")} />
          </div>
          <div className="field">
            <label>İlçe</label>
            <input value={f.district} onChange={set("district")} />
          </div>
        </div>
        <h3>Yetkili kişi</h3>
        <div className="grid-2">
          <div className="field">
            <label>Ad soyad</label>
            <input required value={f.fullName} onChange={set("fullName")} />
          </div>
          <div className="field">
            <label>Cep telefonu</label>
            <input value={f.phone} onChange={set("phone")} inputMode="tel" />
          </div>
          <div className="field">
            <label>E-posta</label>
            <input required type="email" value={f.email} onChange={set("email")} />
          </div>
          <div className="field">
            <label>Şifre (en az 8 karakter)</label>
            <input required type="password" minLength={8} value={f.password} onChange={set("password")} />
          </div>
        </div>
        <div className="consent-block">
          <label className="consent-row">
            <input type="checkbox" checked={f.kvkkConsent} onChange={set("kvkkConsent")} />
            <span>
              <Link href="/yasal/aydinlatma" target="_blank">KVKK Aydınlatma Metni</Link>’ni okudum.
            </span>
          </label>
          <label className="consent-row">
            <input type="checkbox" checked={f.termsAccepted} onChange={set("termsAccepted")} />
            <span>
              <Link href="/yasal/uyelik-sozlesmesi" target="_blank">Üyelik ve Kullanım Koşulları</Link>’nı kabul ediyorum.
            </span>
          </label>
        </div>
        <div className="consent-block">
          <div className="consent-head">
            İsteğe bağlı izinler <span className="subtle">· vermeseniz de üye olursunuz, sonra Gizlilik ve izinler’den değiştirebilirsiniz</span>
          </div>
          {OPTIONAL_CONSENTS.map((k) => (
            <label key={k} className="consent-row">
              <input type="checkbox" checked={opt[k]} onChange={(e) => setOpt({ ...opt, [k]: e.target.checked })} />
              <span>
                {CONSENTS[k].label}{" "}
                <Link href={`/yasal/${CONSENTS[k].doc}`} target="_blank" className="subtle">
                  Ayrıntı
                </Link>
              </span>
            </label>
          ))}
        </div>
        <ErrorBox error={error} />
        <button className="btn btn-primary btn-block" disabled={busy || !f.kvkkConsent || !f.termsAccepted || !taxType} style={{ marginTop: 16 }}>
          {busy ? "Hesap açılıyor…" : "Hesabımı aç"}
        </button>
        <p className="subtle" style={{ marginTop: 10 }}>
          Mükellefiyetiniz GİB kayıtlarından otomatik doğrulanır.
        </p>
      </form>
    </div>
  );
}

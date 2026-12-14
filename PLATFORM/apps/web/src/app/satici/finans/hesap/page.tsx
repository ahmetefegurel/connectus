"use client";

import Link from "next/link";
import { useState } from "react";
import { PageHead, useLoad } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import type { SellerSummary } from "../../types";
import { PartnerTag } from "@/lib/partners";

/** TR IBAN: TR + 24 hane, mod-97 kontrolü */
function ibanError(raw: string): string | null {
  const s = raw.replace(/\s+/g, "").toUpperCase();
  if (!s) return "IBAN girin.";
  if (!s.startsWith("TR")) return "IBAN “TR” ile başlamalı.";
  if (!/^TR\d{24}$/.test(s)) return `TR IBAN 26 karakterdir (TR + 24 rakam); siz ${s.length} karakter girdiniz.`;
  const num = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rem = 0;
  for (const ch of num) rem = (rem * 10 + Number(ch)) % 97;
  return rem === 1 ? null : "IBAN kontrol hanesi tutmuyor; rakamları tekrar kontrol edin.";
}

const group = (raw: string) =>
  raw
    .replace(/\s+/g, "")
    .toUpperCase()
    .replace(/(.{4})/g, "$1 ")
    .trim();

export default function PayoutAccount() {
  const { data: s, error, reload } = useLoad<SellerSummary>("/finance/seller/summary");
  const [iban, setIban] = useState("");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const v = ibanError(iban);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (v) return;
    setBusy(true);
    setSaveErr(null);
    setOk(false);
    try {
      await api("/orgs/me", { method: "PATCH", body: { iban: iban.replace(/\s+/g, "") } });
      setOk(true);
      setIban("");
      setTouched(false);
      reload();
    } catch (err) {
      setSaveErr(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-lg">
      <PageHead eyebrow="Firmam · Finans" title="Ödeme" accent="hesabı" />
      <ErrorBox error={error} />
      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Kayıtlı hesap</h3>
          <div className="mono num" style={{ fontSize: 18, letterSpacing: "0.04em" }}>{s ? (s.iban ?? "IBAN kayıtlı değil") : "…"}</div>
          {s && (
            <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
              {s.payoutAccountVerified ? (
                <span className="badge badge-ok">Ödeme alt hesabı aktif</span>
              ) : (
                <span className="badge badge-warn">Ödeme alt hesabı aktif değil</span>
              )}
            </div>
          )}
          <p className="subtle">
            Hakedişler lisanslı ödeme kuruluşu<PartnerTag kind="payment" /> tarafından doğrudan bu IBAN’a gönderilir; para platform hesabından geçmez. IBAN’ın ticari
            unvanınıza ait olması gerekir; unvan–IBAN eşleşmesini banka doğrular.
          </p>
          {s && !s.payoutAccountVerified && (
            <p className="subtle">
              Alt hesap, firma doğrulaması tamamlandığında açılır. <Link href="/satici/ayarlar" style={{ color: "var(--copper)" }}>Doğrulama durumunu gör</Link>
            </p>
          )}
        </div>
        <form className="card stack" onSubmit={submit} noValidate>
          <h3 style={{ margin: 0 }}>{s?.iban ? "IBAN’ı değiştir" : "IBAN ekle"}</h3>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="iban">Yeni IBAN</label>
            <input
              id="iban"
              className="mono"
              inputMode="text"
              autoComplete="off"
              placeholder="TR00 0000 0000 0000 0000 0000 00"
              value={group(iban)}
              maxLength={32}
              onChange={(e) => setIban(e.target.value)}
              onBlur={() => setTouched(true)}
              aria-invalid={touched && !!v}
            />
          </div>
          {touched && v && <div className="alert alert-warn">{v}</div>}
          <ErrorBox error={saveErr} />
          {ok && <div className="alert alert-ok">IBAN kaydedildi. Değişiklik bir sonraki aktarımdan itibaren geçerlidir.</div>}
          <div>
            <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? "Kaydediliyor…" : "IBAN’ı kaydet"}</button>
          </div>
          <p className="subtle">Güvenlik için IBAN değişiklikleri kayıt altına alınır.</p>
        </form>
      </div>
    </div>
  );
}

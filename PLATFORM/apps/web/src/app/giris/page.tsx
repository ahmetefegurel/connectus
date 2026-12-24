"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";
import { takeReturn } from "@/lib/donus";
import { useAuth } from "@/lib/store";

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="card" style={{ maxWidth: 440, margin: "40px auto", padding: 32 }}>
      <div className="eyebrow" style={{ marginBottom: 10 }}>Al Götür</div>
      <h1>
        Tekrar <span className="serif">hoş geldin.</span>
      </h1>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await login(email, password);
            const me = await api<{ org: { type: string } }>("/me");
            router.push(takeReturn(me.org.type) ?? (me.org.type === "SELLER" ? "/satici/urun-ekle" : me.org.type === "PLATFORM" ? "/yonetim" : "/ajan"));
          } catch (err) {
            setError(errMsg(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="field">
          <label>E-posta</label>
          <input type="text" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </div>
        <div className="field">
          <label>Şifre</label>
          <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
        </div>
        <ErrorBox error={error} />
        <button className="btn btn-primary btn-block" disabled={busy} style={{ marginTop: 12 }}>
          {busy ? "Giriş yapılıyor…" : "Giriş yap"}
        </button>
      </form>
      {process.env.NODE_ENV !== "production" && (
        <div className="card card-flat" style={{ marginTop: 18, padding: 16 }}>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Demo hesapları</div>
          <p className="subtle" style={{ marginBottom: 10 }}>
            Hızlı giriş: <span className="mono">admin / admin</span> (alıcı) · <span className="mono">satici / satici</span> (satıcı)
          </p>
          <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            {[
              ["Alıcı · Kerem (proje firması)", "proje@tedarikhub.test"],
              ["Satıcı · Demir Ahşap Mobilya", "demir-ahsap@tedarikhub.test"],
              ["Atölye · Ayşe (onay bekliyor)", "ozturk-atolye@tedarikhub.test"],
              ["Operasyon ekibi (yönetim paneli)", "ops@tedarikhub.test"],
            ].map(([label, mail]) => (
              <button
                key={mail}
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setEmail(mail!);
                  setPassword("Demo12345!");
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="subtle" style={{ marginTop: 16 }}>
        Hesabınız yok mu? <Link href="/kayit" style={{ color: "var(--copper)" }}>Toptancı hesabı açın</Link>
      </p>
    </div>
  );
}

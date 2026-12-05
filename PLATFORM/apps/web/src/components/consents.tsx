"use client";

import { CONSENTS, type ConsentKind } from "@tedarikhub/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { fmtDate } from "@/components/dashboard";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface ConsentItem {
  kind: ConsentKind;
  required: boolean;
  title: string;
  label: string;
  detail: string;
  doc: string;
  ifNot?: string;
  granted: boolean;
  at: string | null;
  version: string | null;
  outdated: boolean;
}
interface ConsentResponse {
  version: string;
  items: ConsentItem[];
  history: { kind: ConsentKind; granted: boolean; version: string; channel: string; at: string }[];
}

const CHANNEL: Record<string, string> = { kayit: "Kayıt formu", ayarlar: "Bu ekran", ai_istemi: "Yapay zekâ ekranı", tohum: "Demo hesap" };

export async function setConsent(kind: ConsentKind, granted: boolean, channel: "ayarlar" | "ai_istemi" = "ayarlar") {
  await api("/account/consents", { method: "PUT", body: { kind, granted, channel } });
}

/** Gizlilik ve izinler: zorunlu onaylar (bilgi) + isteğe bağlı rızalar (aç/kapat) + değişiklik geçmişi */
export function ConsentSettings() {
  const [data, setData] = useState<ConsentResponse | null>(null);
  const [busy, setBusy] = useState<ConsentKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => api<ConsentResponse>("/account/consents").then(setData).catch((e) => setError(errMsg(e))), []);
  useEffect(() => {
    void load();
  }, [load]);

  const toggle = async (k: ConsentKind, granted: boolean) => {
    setBusy(k);
    setError(null);
    try {
      await setConsent(k, granted);
      await load();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  if (!data) return error ? <ErrorBox error={error} /> : <div className="empty">Yükleniyor…</div>;
  const required = data.items.filter((i) => i.required);
  const optional = data.items.filter((i) => !i.required);
  return (
    <div className="stack consent-settings">
      <div>
        <h1 style={{ marginBottom: 4 }}>Gizlilik ve izinler</h1>
        <p className="subtle" style={{ margin: 0 }}>
          İsteğe bağlı izinleri istediğiniz an açıp kapatabilirsiniz; kapatmak üyeliğinizi etkilemez. Metin sürümü: {data.version}.{" "}
          <Link href="/yasal">Tüm yasal metinler</Link>
        </p>
      </div>
      <ErrorBox error={error} />

      <section className="card card-flat">
        <div className="eyebrow">İsteğe bağlı izinler (açık rıza)</div>
        {optional.map((i) => (
          <div key={i.kind} className="consent-item">
            <div className="consent-item-text">
              <strong>{i.title}</strong>
              <p>{i.detail}</p>
              {!i.granted && i.ifNot && <p className="subtle">Kapalıyken: {i.ifNot}</p>}
              <p className="subtle">
                {i.at ? `${i.granted ? "Verildi" : "Kapatıldı"}: ${fmtDate(i.at, true)}` : "Henüz seçim yapılmadı"}
                {i.outdated && " · metin güncellendi, yeniden onay gerekir"} · <Link href={`/yasal/${i.doc}`}>Metni oku</Link>
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={i.granted}
              aria-label={i.title}
              className={`switch ${i.granted ? "on" : ""}`}
              disabled={busy === i.kind}
              onClick={() => toggle(i.kind, !i.granted)}
            >
              <span />
            </button>
          </div>
        ))}
      </section>

      <section className="card card-flat">
        <div className="eyebrow">Üyelik için gerekenler</div>
        {required.map((i) => (
          <div key={i.kind} className="consent-item">
            <div className="consent-item-text">
              <strong>{i.title}</strong>
              <p>{i.detail}</p>
              <p className="subtle">
                {i.at ? `Onaylandı: ${fmtDate(i.at, true)}` : "Kayıt yok"} · <Link href={`/yasal/${i.doc}`}>Metni oku</Link>
              </p>
            </div>
            <span className="badge badge-ok">{i.granted ? "Onaylı" : "Eksik"}</span>
          </div>
        ))}
      </section>

      <details className="card card-flat">
        <summary className="eyebrow" style={{ cursor: "pointer" }}>
          Değişiklik geçmişi ({data.history.length})
        </summary>
        <table className="legal-table" style={{ marginTop: 12 }}>
          <thead>
            <tr>
              <th>Tarih</th>
              <th>İzin</th>
              <th>Durum</th>
              <th>Nereden</th>
            </tr>
          </thead>
          <tbody>
            {data.history.map((h, idx) => (
              <tr key={idx}>
                <td>{fmtDate(h.at, true)}</td>
                <td>{CONSENTS[h.kind]?.title ?? h.kind}</td>
                <td>{h.granted ? "Verildi" : "Geri alındı"}</td>
                <td>{CHANNEL[h.channel] ?? h.channel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>

      <p className="subtle">
        KVKK kapsamındaki haklarınız (bilgi isteme, düzeltme, silme, itiraz) için <Link href="/yasal/aydinlatma">Aydınlatma Metni</Link>’ndeki başvuru
        kanallarını kullanabilirsiniz.
      </p>
    </div>
  );
}

/** Yapay zekâ özelliği rıza istediğinde ekranda çıkan kart: tek tıkla rıza verip isteği tekrarlar */
export function AiConsentPrompt({ onGranted }: { onGranted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = CONSENTS.ai_yurtdisi;
  return (
    <div className="ai-consent card card-flat">
      <div className="eyebrow">Yapay zekâ için izniniz gerekiyor</div>
      <p style={{ margin: "6px 0" }}>{c.detail}</p>
      <p className="subtle" style={{ margin: "0 0 12px" }}>
        {c.ifNot} <Link href="/yasal/acik-riza">Açık Rıza Metni</Link>
      </p>
      <ErrorBox error={error} />
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button
          className="btn btn-primary btn-sm"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await setConsent("ai_yurtdisi", true, "ai_istemi");
              onGranted();
            } catch (e) {
              setError(errMsg(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Kaydediliyor…" : "Açık rıza veriyorum, devam et"}
        </button>
        <Link className="btn btn-ghost btn-sm" href="/izinlerim">
          Tüm izinlerim
        </Link>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { agoText, fmtDateTime, OpsHeader } from "@/components/ops/shell";
import { ErrorBox } from "@/components/ui";
import { api, errMsg } from "@/lib/api";

interface Item {
  id: string;
  at: string;
  status: "gonderildi" | "atlandi" | "hata";
  channel: string;
  kind: string;
  text: string;
  to: string | null;
  reason: string | null;
  org: { id: string; name: string; type: "BUYER" | "SELLER" | "PLATFORM" } | null;
}
interface Data {
  channel: { name: string; label: string; simulated: boolean };
  items: Item[];
  summary: { sent: number; skipped: number; failed: number };
}

const KIND_LABEL: Record<string, string> = {
  odeme_alindi: "Ödeme emanette",
  vade_basladi: "Vade başladı",
  vade_gunu: "Vade günü",
  tahsilat: "Tahsilata devir",
};
const kindLabel = (k: string) => {
  if (KIND_LABEL[k]) return KIND_LABEL[k];
  const before = /^vade_(\d+)_gun_once$/.exec(k);
  if (before) return `Vadeye ${before[1]} gün`;
  const late = /^gecikme_(\d+)_gun$/.exec(k);
  if (late) return `${late[1]} gün gecikme`;
  return k;
};
const STATUS: Record<Item["status"], { text: string; cls: string }> = {
  gonderildi: { text: "Gönderildi", cls: "badge-ok" },
  atlandi: { text: "Telefon yok", cls: "badge-warn" },
  hata: { text: "Gönderilemedi", cls: "badge-danger" },
};

export default function Notifications() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<Data>("/admin/bildirimler").then(setData).catch((e) => setError(errMsg(e)));
  }, []);

  return (
    <div className="stack-lg">
      <OpsHeader
        title="Bildirimler"
        lead={`Alıcı ve satıcıların telefonuna giden mesajlar: ödeme emanete alındığında satıcıya, vadeli alım başladığında ve vade yaklaştığında alıcıya. Numaralar maskeli tutulur.${data ? ` Kanal: ${data.channel.label}.` : ""}`}
      />
      <ErrorBox error={error} />
      {!data && !error && <div className="card empty">Yükleniyor…</div>}
      {data && (
        <div className="card row" style={{ gap: 24, flexWrap: "wrap" }}>
          <span>
            <strong className="num">{data.summary.sent}</strong> <span className="subtle">gönderildi</span>
          </span>
          <span>
            <strong className="num">{data.summary.skipped}</strong> <span className="subtle">telefonu olmadığı için atlandı</span>
          </span>
          <span>
            <strong className="num">{data.summary.failed}</strong> <span className="subtle">gönderilemedi</span>
          </span>
        </div>
      )}
      {data && data.items.length === 0 && (
        <div className="card empty">Henüz bildirim yok. Bir sipariş ödendiğinde ya da vade hatırlatması zamanı geldiğinde burada görünür.</div>
      )}
      {data?.items.map((n) => (
        <article key={n.id} className="card stack">
          <div className="row" style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <span>
              <strong>{n.org?.name ?? "Bilinmeyen firma"}</strong>
              <span className="subtle">
                {" "}
                · {n.org?.type === "SELLER" ? "satıcı" : n.org?.type === "BUYER" ? "alıcı" : "firma"}
                {n.to ? ` · ${n.to}` : ""} · {agoText(n.at)}
              </span>
            </span>
            <span className="row" style={{ gap: 6 }}>
              <span className="badge badge-brand">{kindLabel(n.kind)}</span>
              <span className={`badge ${STATUS[n.status].cls}`}>{STATUS[n.status].text}</span>
            </span>
          </div>
          <div>{n.text}</div>
          <div className="subtle">
            {n.channel} · {fmtDateTime(n.at)}
            {n.reason ? ` · ${n.reason}` : ""}
          </div>
        </article>
      ))}
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { RiskCenter } from "@/components/ops/risk-center";
import { agoText, OpsHeader, useOps, type OpsSummary } from "@/components/ops/shell";
import { api } from "@/lib/api";

interface OpsAction {
  id: string;
  action: string;
  label: string;
  subject: string;
  who: string | null;
  at: string;
  note: string | null;
}

const TODO: { href: string; icon: IconName; n: (s: OpsSummary) => number; one: string; none: string; urgent?: boolean }[] = [
  { href: "/yonetim/saticilar", icon: "shield", n: (s) => s.pendingSellers, one: "satıcı doğrulama bekliyor", none: "Doğrulama bekleyen satıcı yok", urgent: true },
  { href: "/yonetim/ihtilaflar", icon: "hand", n: (s) => s.openDisputes, one: "itiraz karar bekliyor", none: "Açık itiraz yok", urgent: true },
  { href: "/yonetim/belgeler", icon: "eye", n: (s) => s.highFraudDocs, one: "belge yüksek sahtecilik şüphesi taşıyor", none: "Yüksek şüpheli belge yok", urgent: true },
  { href: "/yonetim/kacak", icon: "chat", n: (s) => s.leakage7d, one: "mesajda son 7 günde platform dışına çekme girişimi", none: "Son 7 günde kaçak mesajı yok" },
  { href: "/yonetim/vade", icon: "wallet", n: (s) => s.vadeLate, one: "vadeli alımın vadesi geçti", none: "Vadesi geçen vadeli alım yok", urgent: true },
  { href: "/yonetim/operator", icon: "lock", n: (s) => s.lineHolds, one: "hesabın telefon hattında son 72 saatte SIM değişikliği var", none: "SIM'i yeni değişen hat yok", urgent: true },
];

function WorkQueue() {
  const { summary } = useOps();
  if (!summary)
    return (
      <div className="ops-todo">
        {TODO.map((t) => (
          <div key={t.href} className="ops-todo-item skeleton" />
        ))}
      </div>
    );
  return (
    <div className="ops-todo">
      {TODO.map((t) => {
        const n = t.n(summary);
        return (
          <Link key={t.href} href={t.href} className={`ops-todo-item${n > 0 ? (t.urgent ? " urgent" : " notice") : " clear"}`}>
            <span className="ops-todo-ico">
              <Icon name={n > 0 ? t.icon : "check"} size={18} />
            </span>
            <span className="ops-todo-text">
              {n > 0 ? (
                <>
                  <strong className="num">{n}</strong> {t.one}
                </>
              ) : (
                t.none
              )}
            </span>
            <Icon name="chevron" size={16} className="ops-todo-go" />
          </Link>
        );
      })}
    </div>
  );
}

function RecentOps() {
  const [rows, setRows] = useState<OpsAction[] | null>(null);
  useEffect(() => {
    api<OpsAction[]>("/admin/islemler").then(setRows).catch(() => setRows([]));
  }, []);
  if (!rows) return null;
  return (
    <section className="stack">
      <h2 style={{ margin: 0 }}>Son operasyon işlemleri</h2>
      {rows.length === 0 ? (
        <div className="card empty">Henüz kayıtlı işlem yok. Satıcı onayı, red ve itiraz kararları burada kimin yaptığıyla görünür.</div>
      ) : (
        <ul className="ops-log card">
          {rows.map((r) => (
            <li key={r.id}>
              <span className="ops-log-what">
                <strong>{r.label}</strong> · {r.subject}
                {r.note && <span className="subtle"> · {r.note}</span>}
              </span>
              <span className="subtle ops-log-meta">
                {r.who ?? "Sistem"} · {agoText(r.at)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function OpsOverview() {
  return (
    <div className="stack-lg">
      <OpsHeader title="Genel bakış" lead="Ekibin bekleyen işleri ve platformun risk görünümü." />
      <WorkQueue />
      <div className="stack">
        <h2 style={{ margin: 0 }}>Risk merkezi</h2>
        <RiskCenter />
      </div>
      <RecentOps />
    </div>
  );
}

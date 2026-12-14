"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";
import { api } from "@/lib/api";

export interface OpsSummary {
  pendingSellers: number;
  openDisputes: number;
  openOrders: number;
  leakage7d: number;
  highFraudDocs: number;
  flaggedDocs: number;
  /** Hattında son 72 saatte SIM değişikliği olan kullanıcı */
  lineHolds: number;
  /** Vadesi geçmiş veya tahsilata devredilmiş vadeli alım */
  vadeLate: number;
}

const OpsCtx = createContext<{ summary: OpsSummary | null; refresh: () => void }>({ summary: null, refresh: () => {} });
/** Bir işlemden sonra menüdeki sayıları tazelemek için */
export const useOps = () => useContext(OpsCtx);

interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  count?: (s: OpsSummary) => number;
  /** Sayı kırmızı mı (acil) yoksa nötr mü */
  urgent?: boolean;
}

const NAV: NavItem[] = [
  { href: "/yonetim", label: "Genel bakış", icon: "chart" },
  { href: "/yonetim/saticilar", label: "Satıcı doğrulama", icon: "shield", count: (s) => s.pendingSellers, urgent: true },
  { href: "/yonetim/siparisler", label: "Siparişler", icon: "package", count: (s) => s.openOrders },
  { href: "/yonetim/ihtilaflar", label: "İhtilaflar", icon: "hand", count: (s) => s.openDisputes, urgent: true },
  { href: "/yonetim/belgeler", label: "Belge sahteciliği", icon: "eye", count: (s) => s.highFraudDocs, urgent: true },
  { href: "/yonetim/kacak", label: "Kaçak uyarıları", icon: "chat", count: (s) => s.leakage7d },
  { href: "/yonetim/vade", label: "Vadeli alımlar", icon: "wallet", count: (s) => s.vadeLate, urgent: true },
  { href: "/yonetim/operator", label: "Operatör sinyalleri", icon: "lock", count: (s) => s.lineHolds, urgent: true },
  { href: "/yonetim/bildirimler", label: "Bildirimler", icon: "chat" },
  { href: "/yonetim/etki", label: "Etki ölçümü", icon: "spark" },
];

export function OpsShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [summary, setSummary] = useState<OpsSummary | null>(null);
  const refresh = useCallback(() => {
    api<OpsSummary>("/admin/ozet").then(setSummary).catch(() => {});
  }, []);
  useEffect(refresh, [refresh, path]);
  const active = (h: string) => (h === "/yonetim" ? path === h : path === h || path.startsWith(h + "/"));

  return (
    <OpsCtx.Provider value={{ summary, refresh }}>
      <div className="ops">
        <nav className="ops-nav" aria-label="Operasyon menüsü">
          <div className="ops-nav-title">Yönetim paneli</div>
          {NAV.map((n) => {
            const c = summary && n.count ? n.count(summary) : 0;
            return (
              <Link key={n.href} href={n.href} className={`ops-nav-item${active(n.href) ? " active" : ""}`}>
                <Icon name={n.icon} size={18} />
                <span>{n.label}</span>
                {c > 0 && <span className={`ops-count${n.urgent ? " urgent" : ""}`}>{c}</span>}
              </Link>
            );
          })}
        </nav>
        <div className="ops-main">{children}</div>
      </div>
    </OpsCtx.Provider>
  );
}

/** Her ekranın başlığı: kısa ad, ne işe yaradığı tek cümle, sağda isteğe bağlı eylem */
export function OpsHeader({ title, lead, action }: { title: string; lead?: ReactNode; action?: ReactNode }) {
  return (
    <div className="ops-head">
      <div>
        <h1>{title}</h1>
        {lead && <p className="subtle">{lead}</p>}
      </div>
      {action}
    </div>
  );
}

export const fmtDateTime = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString("tr-TR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
export const fmtDay = (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString("tr-TR", { day: "numeric", month: "short", year: "numeric" }) : "—");
export const agoText = (d: string) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60_000);
  if (m < 60) return `${Math.max(1, m)} dk önce`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} saat önce`;
  return `${Math.round(h / 24)} gün önce`;
};

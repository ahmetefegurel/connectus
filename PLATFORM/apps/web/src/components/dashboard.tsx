"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Icon, type IconName } from "@/components/icons";
import { api, errMsg } from "@/lib/api";
import { useAuth } from "@/lib/store";

export interface DashItem {
  href: string;
  label: string;
  /** Yalnızca tam eşleşmede aktif (ör. panel kökü) */
  exact?: boolean;
  /** Panel dışına çıkan bağlantı */
  external?: boolean;
  count?: number;
  /** Aynı menü öğesinin kapsadığı diğer sayfalar (ör. Ürün ekle → katalog aktar) */
  also?: string[];
  icon?: IconName;
}
export interface DashGroup {
  label: string;
  items: DashItem[];
}

const VERIFICATION: Record<string, { label: string; tone: string }> = {
  VERIFIED: { label: "Doğrulanmış firma", tone: "badge-ok" },
  PENDING: { label: "Doğrulama bekliyor", tone: "badge-warn" },
  REJECTED: { label: "Doğrulama reddedildi", tone: "badge-danger" },
};

export function VerificationBadge({ status }: { status: string }) {
  const v = VERIFICATION[status] ?? { label: status, tone: "" };
  return <span className={`badge ${v.tone}`}>{v.label}</span>;
}

/** Firma adının baş harfleri (ör. "Demir Ahşap Mobilya" → "DA") */
export function orgInitials(name: string) {
  return name
    .split(/\s+/)
    .filter((w) => w.length > 2 && !/^(san|tic|ltd|şti|a\.?ş)\.?$/i.test(w))
    .slice(0, 2)
    .map((w) => w.charAt(0).toLocaleUpperCase("tr-TR"))
    .join("");
}

/** Alibaba "My Alibaba" tarzı sol menülü panel iskeleti. 900px altında menü yatay çiplere döner.
 *  storeHref: firmanın herkese açık mağaza sayfası; firma adının hemen altında, her sayfada görünür. */
export function DashboardShell({ title, groups, children, cta, storeHref }: { title: string; groups: DashGroup[]; children: ReactNode; cta?: ReactNode; storeHref?: string }) {
  const path = usePathname();
  const { me } = useAuth();
  // En uzun eşleşen bağlantı aktif olur (ör. /satici/finans/islemler, /satici/finans'ı ezmesin)
  const all = groups.flatMap((g) => g.items).filter((i) => !i.external);
  const hit = (h: string, exact?: boolean) => (exact ? path === h : path === h || path.startsWith(h + "/"));
  const activeHref = all
    .filter((i) => hit(i.href, i.exact) || (i.also ?? []).some((a) => hit(a)))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <div className="dash">
      <aside className="dash-nav" aria-label={`${title} menüsü`}>
        <div className="dash-org">
          {me && (
            <>
              <div className="dash-org-id">
                <span className="org-mono" aria-hidden>{orgInitials(me.org.legalName)}</span>
                <div style={{ minWidth: 0 }}>
                  <div className="eyebrow">{title}</div>
                  <strong title={me.org.legalName}>{me.org.legalName}</strong>
                </div>
              </div>
              <VerificationBadge status={me.org.verificationStatus} />
            </>
          )}
          {storeHref && (
            <Link href={storeHref} target="_blank" className="dash-store">
              <Icon name="store" size={16} />
              <span>Mağaza sayfam</span>
              <Icon name="external" size={14} />
            </Link>
          )}
        </div>
        {cta}
        {groups.map((g) => (
          <nav className="dash-group" key={g.label} aria-label={g.label}>
            <div className="eyebrow">{g.label}</div>
            <div className="dash-links">
              {g.items.map((i) => (
                <Link
                  key={i.href}
                  href={i.href}
                  className={`dash-link ${i.href === activeHref ? "active" : ""}`}
                  aria-current={i.href === activeHref ? "page" : undefined}
                >
                  {i.icon && <Icon name={i.icon} size={16} />}
                  <span className="dash-link-label">{i.label}</span>
                  {i.count ? <span className="dash-count">{i.count}</span> : null}
                  <span className="dash-chev" aria-hidden>
                    <Icon name={i.external ? "external" : "chevron"} size={14} />
                  </span>
                </Link>
              ))}
            </div>
          </nav>
        ))}
      </aside>
      <div className="dash-main">{children}</div>
    </div>
  );
}

/** Aynı konunun alt sayfaları arasında geçiş (sol menüde tek öğe, sayfada sekme) */
export function SubTabs({ items }: { items: { href: string; label: string; exact?: boolean }[] }) {
  const path = usePathname();
  return (
    <nav className="chips subtabs" aria-label="Alt sayfalar">
      {items.map((i) => {
        const on = i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/");
        return (
          <Link key={i.href} href={i.href} className={`chip${on ? " active" : ""}`} aria-current={on ? "page" : undefined}>
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Sayfa başlığı: mono eyebrow + tek italik serif kelime */
export function PageHead({ eyebrow, title, accent, children }: { eyebrow: string; title: string; accent?: string; children?: ReactNode }) {
  return (
    <div className="dash-head">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>
          {title} {accent && <span className="serif">{accent}</span>}
        </h1>
      </div>
      {children && <div className="row" style={{ flexWrap: "wrap" }}>{children}</div>}
    </div>
  );
}

export function Kpi({ label, value, hint, accent, icon, trend }: { label: string; value: ReactNode; hint?: ReactNode; accent?: boolean; icon?: IconName; trend?: number | null }) {
  return (
    <div className={`kpi ${accent ? "kpi-accent" : ""}`}>
      <div className="kpi-top">
        {icon && (
          <span className="kpi-ico" aria-hidden>
            <Icon name={icon} size={17} />
          </span>
        )}
        <span className="kpi-label">{label}</span>
      </div>
      <span className="kpi-value">{value}</span>
      <div className="kpi-foot">
        {trend != null && (
          <span className={`trend ${trend >= 0 ? "up" : "down"}`}>
            {trend >= 0 ? "▲" : "▼"} %{Math.abs(trend).toLocaleString("tr-TR")}
          </span>
        )}
        {hint && <span className="kpi-hint">{hint}</span>}
      </div>
    </div>
  );
}

/** Kontrol paneli kutusu: başlık + canlı işaret + içerik (KPI'lar) */
export function DashBoard({ title = "Kontrol paneli", meta, children }: { title?: string; meta?: ReactNode; children: ReactNode }) {
  const [now, setNow] = useState<string>("");
  useEffect(() => setNow(new Date().toLocaleString("tr-TR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })), []);
  return (
    <section className="board" aria-label={title}>
      <header className="board-head">
        <div className="board-title">
          <span className="board-ico" aria-hidden>
            <Icon name="table" size={18} />
          </span>
          <div>
            <h2>{title}</h2>
            <span className="board-meta">{meta ?? "Son 30 gün"}</span>
          </div>
        </div>
        <span className="board-live">
          <span className="status-dot" /> Canlı{now ? ` · ${now}` : ""}
        </span>
      </header>
      {children}
    </section>
  );
}

/** Basit GET yükleyici */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    if (!path) return;
    setError(null);
    api<T>(path)
      .then(setData)
      .catch((e) => setError(errMsg(e)));
  }, [path]);
  useEffect(reload, [reload]);
  return { data, error, reload, setData };
}

export function fmtDate(d: string | Date | null | undefined, withTime = false) {
  if (!d) return "—";
  const x = new Date(d);
  return withTime
    ? x.toLocaleString("tr-TR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })
    : x.toLocaleDateString("tr-TR", { day: "2-digit", month: "short", year: "numeric" });
}

/** baz puan → "%3" / "%1,99" */
export function fmtBps(bps: number) {
  return `%${(bps / 100).toLocaleString("tr-TR", { maximumFractionDigits: 2 })}`;
}

export function hoursLabel(h: number) {
  return h % 24 === 0 && h >= 96 ? `${h / 24} gün` : `${h} saat`;
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  CARD: "Kart (tek çekim)",
  CARD_INSTALLMENT: "Ticari kart taksit",
  BANK_TRANSFER: "Havale / EFT",
};

export function Stars({ value }: { value: number }) {
  const full = Math.round(value);
  return (
    <span className="stars-static" aria-label={`5 üzerinden ${value.toLocaleString("tr-TR")}`}>
      {"★".repeat(full)}
      <span className="off">{"★".repeat(5 - full)}</span>
    </span>
  );
}

export function StarInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="stars" role="radiogroup" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} yıldız`}
          className={n <= value ? "on" : ""}
          onClick={() => onChange(n)}
        >
          ★
        </button>
      ))}
    </div>
  );
}

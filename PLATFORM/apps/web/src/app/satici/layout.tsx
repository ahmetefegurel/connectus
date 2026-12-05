"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { DashboardShell, SubTabs, useLoad, type DashGroup } from "@/components/dashboard";
import { AddProductsCta } from "@/components/add-products";
import { RequireRole } from "@/components/ui";
import { useAuth } from "@/lib/store";
import "../dashboard.css";

interface Counts {
  actions: { invoiceNeeded: number; shipNeeded: number; disputes: number };
  lowStock: unknown[];
}

/** Sol menüde ayrı yer alan sayfalar Firmam menüsü olmadan tam genişlikte açılır */
const FULL_WIDTH = ["/satici/teklifler", "/satici/ai"];

const FINANCE_TABS = [
  { href: "/satici/finans", label: "Bakiye ve hakediş", exact: true },
  { href: "/satici/finans/karlilik", label: "Kârlılık ve vergi" },
  { href: "/satici/finans/islemler", label: "İşlem geçmişi" },
  { href: "/satici/finans/hesap", label: "Ödeme hesabı" },
];

function SellerShell({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  const path = usePathname();
  const { data } = useLoad<Counts>("/dashboard/seller/stats");
  if (FULL_WIDTH.some((p) => path === p || path.startsWith(p + "/"))) return <>{children}</>;
  const orderCount = data ? data.actions.shipNeeded + data.actions.disputes : 0;
  const groups: DashGroup[] = [
    {
      label: "Ürünler",
      items: [
        { href: "/satici", label: "Genel bakış", exact: true, icon: "grid" },
        { href: "/satici/urunler", label: "Ürünlerim", count: data?.lowStock.length, icon: "box" },
        { href: "/satici/urun-ekle", label: "Ürün ekle", also: ["/satici/katalog-aktar"], icon: "plus" },
      ],
    },
    {
      label: "Satışlar",
      items: [
        { href: "/satici/siparisler", label: "Siparişler", count: orderCount, icon: "truck" },
        { href: "/satici/degerlendirmeler", label: "Değerlendirmeler", icon: "star" },
      ],
    },
    {
      label: "Para",
      items: [
        { href: "/satici/finans", label: "Finans", icon: "wallet" },
        { href: "/satici/uyelik", label: "Üyelik paketim", icon: "bolt" },
      ],
    },
    {
      label: "Mağaza",
      items: [
        { href: "/satici/profil-ai", label: "Profil ve belgeler", icon: "shield" },
        { href: "/satici/ayarlar", label: "Mağaza ayarları", icon: "sliders" },
        { href: "/satici/izinler", label: "Gizlilik ve izinler", icon: "lock" },
        { href: "/satici/analiz", label: "Analiz", icon: "chart" },
      ],
    },
  ];
  const tabs = path.startsWith("/satici/finans") ? FINANCE_TABS : null;
  return (
    <DashboardShell title="Firmam" groups={groups} cta={path === "/satici" ? undefined : <AddProductsCta />} storeHref={me ? `/magaza/${me.org.id}` : undefined}>
      {tabs && <SubTabs items={tabs} />}
      {children}
    </DashboardShell>
  );
}

export default function SellerCenterLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={["SELLER"]}>
      <SellerShell>{children}</SellerShell>
    </RequireRole>
  );
}

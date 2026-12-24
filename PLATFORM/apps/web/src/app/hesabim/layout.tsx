"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { DashboardShell, SubTabs, type DashGroup } from "@/components/dashboard";
import { RequireRole } from "@/components/ui";
import "../dashboard.css";

const GROUPS: DashGroup[] = [
  {
    label: "Alışveriş",
    items: [
      { icon: "grid", href: "/hesabim", label: "Genel bakış", exact: true },
      { icon: "box", href: "/hesabim/siparisler", label: "Siparişlerim" },
      { icon: "heart", href: "/hesabim/favoriler", label: "Favoriler" },
    ],
  },
  {
    label: "Para",
    items: [
      { icon: "wallet", href: "/hesabim/odemeler", label: "Ödemeler ve faturalar", also: ["/hesabim/faturalar"] },
      { icon: "clock", href: "/hesabim/vadeler", label: "Vadeli alımlarım" },
      { icon: "bolt", href: "/hesabim/uyelik", label: "Üyelik paketim" },
    ],
  },
  {
    label: "Firma",
    items: [
      { icon: "store", href: "/hesabim/firma", label: "Firma ve adresler", also: ["/hesabim/adresler"] },
      { icon: "star", href: "/hesabim/degerlendirmeler", label: "Değerlendirmelerim" },
      { icon: "lock", href: "/hesabim/izinler", label: "Gizlilik ve izinler" },
    ],
  },
];

/** Sol menüde ayrı yer alan sayfalar (Taleplerim) Firmam menüsü olmadan tam genişlikte açılır */
const FULL_WIDTH = ["/hesabim/teklifler"];
const PAY_TABS = [
  { href: "/hesabim/odemeler", label: "Ödemeler ve cüzdan" },
  { href: "/hesabim/faturalar", label: "Faturalar" },
];
const ORG_TABS = [
  { href: "/hesabim/firma", label: "Firma bilgileri" },
  { href: "/hesabim/adresler", label: "Adresler" },
];

function BuyerShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  if (FULL_WIDTH.some((p) => path === p || path.startsWith(p + "/"))) return <>{children}</>;
  const tabs = PAY_TABS.some((t) => path.startsWith(t.href)) ? PAY_TABS : ORG_TABS.some((t) => path.startsWith(t.href)) ? ORG_TABS : null;
  return (
    <DashboardShell title="Firmam" groups={GROUPS}>
      {tabs && <SubTabs items={tabs} />}
      {children}
    </DashboardShell>
  );
}

export default function BuyerAccountLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={["BUYER"]}>
      <BuyerShell>{children}</BuyerShell>
    </RequireRole>
  );
}

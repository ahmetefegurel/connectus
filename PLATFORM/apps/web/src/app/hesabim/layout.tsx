"use client";

import type { ReactNode } from "react";
import { DashboardShell, type DashGroup } from "@/components/dashboard";
import { RequireRole } from "@/components/ui";
import "../dashboard.css";

const GROUPS: DashGroup[] = [
  {
    label: "Alışveriş",
    items: [
      { href: "/hesabim", label: "Genel Bakış", exact: true },
      { href: "/hesabim/siparisler", label: "Siparişlerim" },
      { href: "/hesabim/teklifler", label: "Teklif Talepleri" },
      { href: "/hesabim/favoriler", label: "Favoriler" },
    ],
  },
  {
    label: "Finans",
    items: [
      { href: "/hesabim/odemeler", label: "Ödemeler ve Cüzdan" },
      { href: "/hesabim/faturalar", label: "Faturalarım" },
    ],
  },
  {
    label: "İletişim",
    items: [
      { href: "/mesajlar", label: "Mesajlar", external: true },
      { href: "/hesabim/degerlendirmeler", label: "Değerlendirmelerim" },
    ],
  },
  {
    label: "Hesap",
    items: [
      { href: "/hesabim/firma", label: "Firma Bilgileri" },
      { href: "/hesabim/adresler", label: "Adreslerim" },
    ],
  },
];

export default function BuyerAccountLayout({ children }: { children: ReactNode }) {
  return (
    <RequireRole roles={["BUYER"]}>
      <DashboardShell title="Hesabım" groups={GROUPS}>
        {children}
      </DashboardShell>
    </RequireRole>
  );
}

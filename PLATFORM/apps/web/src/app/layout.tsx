import type { Metadata } from "next";
import type { ReactNode } from "react";
import { CookieNotice } from "@/components/cookie-notice";
import { LegalFooter } from "@/components/legal";
import { Onboarding } from "@/components/onboarding";
import { SideRail } from "@/components/side-rail";
import { themeBootScript } from "@/components/theme-toggle";
import { Header } from "@/components/ui";
import { Providers } from "@/lib/store";
import "./globals.css";
import "./ai.css";
import "./dark.css";
import "./metre.css";

export const metadata: Metadata = {
  title: "Al Götür — Üreticiden toptana B2B pazar yeri",
  description: "Mobilya ve hırdavatta üreticiden toptan alım: İnegöl’den Masko’ya, Konya OSB’den Perşembe Pazarı’na. İhtiyacını yaz, AI uygun üreticiyi bulsun.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" suppressHydrationWarning>
      <head>
        {/* Gece modu: ilk boyamadan önce uygulanır */}
        <script dangerouslySetInnerHTML={{ __html: themeBootScript }} />
      </head>
      <body>
        <Providers>
          <Header />
          <SideRail />
          <main className="container">{children}</main>
          <LegalFooter />
          <Onboarding />
          <CookieNotice />
        </Providers>
      </body>
    </html>
  );
}

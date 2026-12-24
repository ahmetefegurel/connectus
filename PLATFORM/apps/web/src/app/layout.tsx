import type { Metadata } from "next";
import { Inter, Instrument_Serif, JetBrains_Mono } from "next/font/google";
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
import "./fluid.css";

const sans = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-sans", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin", "latin-ext"], weight: "400", style: "italic", variable: "--font-serif", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin", "latin-ext"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Al Götür — Üreticiden toptana B2B pazar yeri",
  description: "Mobilya ve hırdavatta üreticiden toptan alım: İnegöl’den Masko’ya, Konya OSB’den Perşembe Pazarı’na. İhtiyacını yaz, AI uygun üreticiyi bulsun.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" className={`${sans.variable} ${serif.variable} ${mono.variable}`} suppressHydrationWarning>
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

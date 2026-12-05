import type { Metadata } from "next";
import { Inter, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import type { ReactNode } from "react";
import { Onboarding } from "@/components/onboarding";
import { SideRail } from "@/components/side-rail";
import { Header } from "@/components/ui";
import { Providers } from "@/lib/store";
import "./globals.css";

const sans = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-sans", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin", "latin-ext"], weight: "400", style: "italic", variable: "--font-serif", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin", "latin-ext"], variable: "--font-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Al Götür — Üreticiden toptana, güvenceli B2B pazar yeri",
  description: "Türkiye’nin üretici ve toptancılarından güvenceli toptan alım: tekstil, gıda, meyve-sebze, kırtasiye, ev, elektronik. İhtiyacını yaz, ajan sepeti hazırlasın.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr" className={`${sans.variable} ${serif.variable} ${mono.variable}`}>
      <body>
        <Providers>
          <Header />
          <SideRail />
          <main className="container">{children}</main>
          <Onboarding />
        </Providers>
      </body>
    </html>
  );
}

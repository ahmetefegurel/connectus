import type { Metadata } from "next";
// Fontlar npm paketinden yerel yüklenir: build ve demo internete bağımlı değil.
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "ConnectUs",
  description: "Doğrulanmış tekstil üreticileriyle doğrudan eşleşme",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="tr" className={`${GeistSans.variable} ${GeistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}

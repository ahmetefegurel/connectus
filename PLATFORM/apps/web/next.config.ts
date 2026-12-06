import type { NextConfig } from "next";

/**
 * Güvenlik başlıkları (OWASP Secure Headers): tıklama hilesi (iframe), MIME koklama, yönlendiren adres sızıntısı.
 * CSP yalnızca risksiz yönergeleri içerir; betik kısıtı Next'in satır içi betikleri için nonce altyapısı gerektirir.
 */
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  transpilePackages: ["@tedarikhub/shared"],
  // Sol alttaki hızlı menüyle çakışmasın
  devIndicators: { position: "bottom-right" },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;

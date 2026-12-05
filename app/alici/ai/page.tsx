"use client";

import { AiModeView } from "@/components/aimode/ai-mode-view";
import { Shell } from "@/components/shell";

const NAV = [
  { href: "/alici/ai", label: "AI Mod" },
  { href: "/alici", label: "Hızlı arama" },
  { href: "/alici/teklifler", label: "Teklifler" },
];

export default function BuyerAiModePage() {
  return (
    <Shell wide who="Kerem · Kuzey Basic Giyim (alıcı)" nav={NAV}>
      <AiModeView
        endpoint="/api/ai-mod"
        badge="✦ ConnectUs AI Mod · Meta Muse Glimmer ile çalışır"
        title="Tek soruda tedarik"
        subtitle="Türkiye'deki doğrulanmış tekstil üreticilerini bulmak, karşılaştırmak ve teklif almak için form doldurma. Ne istediğini bir cümleyle yaz, gerisini AI yapsın."
        placeholder="Ne üretilmesini istiyorsun? Ürün, miktar, sertifika, teslim yeri ve süre…"
        followPlaceholder="Devam et: “ilk ikisini karşılaştır”, “önerileni denetle”…"
        tabs={[
          { id: "auto", label: "Öne çıkanlar" },
          { id: "kaynak", label: "Kaynak bulma ve karşılaştırma" },
          { id: "denetim", label: "Tedarikçi denetimi", soon: true },
          { id: "pazarlik", label: "AI pazarlık", soon: true },
        ]}
        examples={{
          auto: [
            "Ayda 5.000 adet %100 pamuk baskılı basic tişört, OEKO-TEX sertifikalı, teslim İstanbul, 6 hafta. En iyi 3 üreticiyi karşılaştır.",
            "Bursa Limonlu Örme ihtiyacımı karşılar mı? Belgelerini ve risklerini incele.",
            "İlk 3 üreticiye hedef 85 TL ve 35 gün termin ile teklif iste.",
          ],
          kaynak: [
            "Ayda 5.000 adet %100 pamuk baskılı basic tişört, OEKO-TEX sertifikalı, teslim İstanbul, 6 hafta. En iyi 3 üreticiyi karşılaştır.",
            "10 bin adet pamuklu polo yaka tişört, 45 gün içinde İstanbul'a teslim. Üreticileri karşılaştır.",
            "Otel için 2.000 takım pamuklu nevresim, Antalya teslim, 30 gün.",
          ],
          denetim: [
            "Bursa Limonlu Örme ihtiyacımı karşılar mı? Belgelerini ve risklerini incele.",
            "Önerilen üreticiyi denetle: kapasite beyanı belgeyle uyumlu mu?",
          ],
          pazarlik: [
            "İlk 3 üreticiye hedef 85 TL ve 35 gün termin ile teklif iste.",
            "Limonlu Örme ile 88 TL'ye pazarlık yap, termin 30 gün kalsın.",
          ],
        }}
        capabilities={[
          {
            tab: "kaynak",
            icon: "🔍",
            title: "Üretici bul ve karşılaştır",
            text: "Ne istediğini yaz; AI 25 doğrulanmış üreticiyi tarar, uymayanları nedeniyle eler, en iyileri yan yana koyar ve birini önerir.",
            example: "“Ayda 5.000 pamuklu tişört, OEKO-TEX, İstanbul teslim”",
          },
          {
            tab: "denetim",
            icon: "🛡️",
            title: "Tedarikçiyi denetle",
            text: "Bir üreticinin belgelerini, beyan-belge tutarlılığını ve güven skorunu inceler; uygun mu, riskli mi söyler.",
            example: "“Limonlu Örme ihtiyacımı karşılar mı?”",
            soon: true,
          },
          {
            tab: "pazarlik",
            icon: "🤝",
            title: "AI ile pazarlık",
            text: "Hedef fiyat ve termini ver; AI üreticilere talep mesajı yazar, cevapları ve karşı teklifleri tek yerde toplar.",
            example: "“İlk 3 üreticiden 85 TL hedefle teklif iste”",
            soon: true,
          },
        ]}
        how={[
          { title: "Tek cümle yaz", text: "Ürün, miktar, sertifika, teslim yeri ve süre. Form yok." },
          { title: "AI işi yapar", text: "Talebi yapılandırır, HS kodunu bulur, üreticileri filtreler, puanlar ve karşılaştırır." },
          { title: "Kararı sen ver", text: "Gerekçeleri gör, denetle, teklif iste. Her AI adımı sağ üstteki “AI paneli”nde açık." },
        ]}
      />
    </Shell>
  );
}

"use client";

import { AiModeView } from "@/components/aimode/ai-mode-view";
import { Shell } from "@/components/shell";

const NAV = [
  { href: "/uretici/ai", label: "AI Mod" },
  { href: "/uretici", label: "Profil" },
  { href: "/uretici/talepler", label: "Talepler" },
];

export default function ProducerAiModePage() {
  return (
    <Shell wide who="Ayşe · Bursa Limonlu Örme (üretici)" nav={NAV}>
      <AiModeView
        endpoint="/api/uretici/ai-mod"
        badge="✦ Üreticiler için AI Mod · Meta Muse Glimmer ile çalışır"
        title="Daha çok iş, daha az evrak"
        subtitle="Sana uyan alıcı taleplerini bul, güven skorunu yükselt, doğru fiyatla teklif ver. Ne istediğini bir cümleyle sor."
        placeholder="Ne yapmak istiyorsunuz? Örneğin “Bana uygun talepler var mı?”"
        followPlaceholder="Devam edin: “bu talebe hangi fiyatı vereyim?”, “neden elendim?”…"
        tabs={[
          { id: "auto", label: "Öne çıkanlar" },
          { id: "firsat", label: "Fırsatlar" },
          { id: "profil", label: "Profil ve güven" },
          { id: "teklif", label: "Teklif asistanı" },
        ]}
        examples={{
          auto: [
            "Bana uygun açık talepler var mı?",
            "Güven skorumu nasıl yükseltirim, hangi adım kaç puan getirir?",
            "En yeni talebe hangi fiyatı ve termini vereyim?",
          ],
          firsat: [
            "Bana uygun açık talepler var mı?",
            "Henüz teklif vermediğim talepleri göster.",
            "Bu hafta hangi işlere teklif vermeliyim?",
          ],
          profil: [
            "Güven skorumu nasıl yükseltirim, hangi adım kaç puan getirir?",
            "Son taleplerde neden elendim?",
            "Profilimde eksik ne var, alıcılar beni neden görmüyor?",
          ],
          teklif: [
            "En yeni talebe hangi fiyatı ve termini vereyim?",
            "Tişört talebi için piyasa fiyat aralığı nedir?",
            "Teklifime yazmam için kısa bir not hazırla.",
          ],
        }}
        capabilities={[
          {
            tab: "firsat",
            icon: "📬",
            title: "Fırsatları yakala",
            text: "Ürünlerine, kapasitene ve sertifikalarına uyan alıcı taleplerini listeler; hangisine henüz teklif vermediğini gösterir.",
            example: "“Bana uygun açık talepler var mı?”",
          },
          {
            tab: "profil",
            icon: "📈",
            title: "Güvenini artır",
            text: "Güven skorunu hangi adımın kaç puan yükselteceğini hesaplar; son taleplerde neden elendiğini söyler.",
            example: "“Güven skorumu nasıl yükseltirim?”",
          },
          {
            tab: "teklif",
            icon: "🧾",
            title: "Doğru teklifi ver",
            text: "Benzer işlerdeki anonim fiyat aralığını, terminini ve kapasiteni hesaba katıp fiyat aralığı önerir, teklif notunu yazar.",
            example: "“Bu talebe hangi fiyatı vereyim?”",
          },
        ]}
        how={[
          { title: "Sor", text: "Form yok; ne istediğinizi kendi cümlenizle yazın." },
          { title: "AI hesaplar", text: "Talepleri, profilinizi, belgelerinizi ve benzer teklifleri tarar." },
          { title: "Siz karar verin", text: "Fiyatı ve teklifi siz verirsiniz; AI aralık ve taslak önerir." },
        ]}
      />
    </Shell>
  );
}

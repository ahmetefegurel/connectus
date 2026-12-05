# ConnectUs · İlerleme

_Son güncelleme: 5 Ara 15:10_

**Ne:** Tekstil üreticilerini (İstanbul + Bursa) doğrulayıp alıcıyla eşleştiren B2B web uygulaması. Case **A3: Economy & Productivity**.
**Demo:** Ayşe (üretici) ürünlerini yazar, sohbetle profilini doldurur, belge yükler → Kerem (alıcı) tek cümle talep yazar, Ayşe'yi uygun üreticiler arasında görür → teklif.
**Yığın:** Next.js 16 · Vercel AI SDK v7 + AI Gateway · Claude Sonnet 5.5 (ana) + Muse Glimmer (talep, HS, gerekçe) · Supabase Postgres + pgvector.
**İlke:** Karar kodda (filtre, skor, kurallar), AI akışın içinde; her AI adımının yedeği var.
**Takvim:** Checkpoint #2 Cmt 20:00 · Kod dondurma Paz 11:30 · Teslim Paz 12:30

## Yapıldı
- S0-S1 iskelet, model katmanı, Muse → Claude yedeği
- S2 şema (Supabase'de), 92 HS kodu, 25 üretici, 5 alıcı
- S3 eşleştirme: filtre + elenme nedenleri, S ve G skorları, alıcı ekranı
- S4 üretici ekranı: ürün → HS, keşif sohbeti (5 tool), canlı profil, yayına alma
- Karanlık modda okunmama düzeltildi
- S5 belge analizi: yükleme (Storage), görselden bilgi (DocExtract), 7 tutarlılık kuralı, güven skoru 50 → 100, alıcı kartında "AI kontrolünden geçti" rozeti; 3 örnek belge (biri tutarsız + gömülü talimat)
- S6 teklif akışı: Ayşe isimsiz talebi görür ve teklif verir (/uretici/talepler); Kerem teklifleri tabloda karşılaştırır (/alici/teklifler); 2 rakip teklif tohumdan, "örnek teklif" etiketli
- **Demo döngüsü uçtan uca çalışıyor** (modelsiz, yedeklerle): sertifika sonrası Ayşe aramada 1. sırada

## Sırada
- [ ] **Model erişimi** (Vercel kart + bütçe) → `npm run smoke`, `npm run embed` — 20:00'den önce şart
- [ ] Vercel deploy (isteğe bağlı, ücretsiz) — akşam
- [ ] S7 şeffaflık paneli
- [ ] S8 sağlamlaştırma · S10 README · deck

## Atlandı
Kariyer modu (deck'te tek slayt) · gerçek giriş · shadcn bileşenleri (düz Tailwind) · sesli keşif, operatör ekranı, anonim mod (vakit kalırsa)

## Notlar
- Kod yama olarak geliyor: `git am -3 ~/Downloads/<dosya>.patch`
- `npm run seed` demo verisini sıfırlar · `npm run demo:rfq` alıcı akışını terminalde dener
- HS tablosu resmî GTİP'ten kontrol edilmeli
- Model yokken belge okuma yalnızca 3 örnek belgede çalışır (kayıtlı çıkarım)
- Kredi/yetki hatası alınca model 5 dk denenmez, ekranlar doğrudan yedekle hızlı çalışır

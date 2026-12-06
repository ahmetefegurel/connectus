# Al Götür · İlerleme

_Son güncelleme: 5 Ara 19:50_

**Ne:** Mobilya ve hırdavat için B2B toptan pazar yeri (arkadaşın Al Götür platformu + ConnectUs AI katmanı). Case **A3: Economy & Productivity**.
**Uygulama:** `PLATFORM/` (npm workspaces: Fastify API + Next.js web + Expo satıcı mobil). Kökteki eski ConnectUs Next.js uygulaması kaldırıldı; özellikleri Al Götür'e taşındı.
**Demo:** Kerem (alıcı) tek cümle talep yazar → AI formu ve HS kodunu doldurur → uygun üreticiler skorla, elenenler nedenle → teklifleri AI ile karşılaştırır, pazarlık mesajı hazırlar. Ayşe (atölye) profil asistanıyla bilgilerini doldurur, E1 belgesini yükler → güven 32 → 82, talebe eşleşir.
**Model:** Muse Glimmer önce, Claude yedek, ikisi de yoksa kural yedeği. Her çağrı üst menüdeki AI panelinde.
**Takvim:** Kod dondurma Paz 11:30 · Teslim Paz 12:30

## Yapıldı
- Sektör mobilya + hırdavat: katalog (95 ürün, 15 satıcı, 17 kategori), 68 HS kodu (94, 73, 82, 83, 84…), belgeler E1/FSC/TSE/CE/ISO
- Al Götür'ün tüm özellikleri korundu (sepet, ödeme güvencesi, sipariş, finans, üyelik, mesaj, katalog aktarma, ürün stüdyosu)
- ConnectUs taşındı: AI ile talep yazma + HS, eşleştirme (S ve G, elenme nedenleri), satıcı talep listesinde uyum skoru, belge AI kontrolü, profil asistanı, AI Mod 4 sekme (sepet · karşılaştır · denetim · pazarlık), üretici AI Asistanı, mağaza sayfasında güven kartı, AI paneli
- Testler: 72 API + 16 iş kuralı, hepsi geçiyor (modelsiz akış dahil)
- **Satıcı karnesi + akıllı eşleştirme (`/eslestir`):** 18 mobilya hırdavatı tedarikçisi (teker, ayak, menteşe, ray, amortisör, kulp, vida, sünger, kumaş, levha) ve onlarla 1.600 simüle esnaf pazarlığı. Sohbetlerden 10 metrik (anlaşma, sorunsuz teslim, termin, hız, pazarlık, çözüm üretme/yaratıcılık, çeşitlilik, büyük sipariş, platform içi güven, fiyat). Alıcı "10 bin A kalite teker, başım ağrımasın" yazar → nedenli sıralama, risk uyarısı, hazır ilk mesaj; sohbet ekranında satıcı riski + sıradaki adım. Doğrulama: ilk öneri gerçekten en uygun %82 (klasik arama %51, rastgele %22). Bağımsız doğrulama (`/karne/dogrulama`): eski %70 sohbetten kurulan karne yeni %30'un sonucunu ayırt ediyor (AUC 0,58–0,76; iade +%6, platform dışı +%12 Brier becerisi; gecikme −%1, az veri), ağırlıklar ±%50 bozulunca 20/20 denemede klasik aramadan iyi. Veri `npm run synth -w @tedarikhub/api`
- Gezinme sadeleşti: sol menü tek ana menü (alıcı: Keşfet, AI Asistan, Taleplerim, Mesajlar, Firmam · satıcı: Firmam, Alıcı talepleri, AI Asistan, Mesajlar); siparişler, ürünler, ürün ekleme, katalog aktarma ve finans "Firmam" içinde; üst menüde tekrar yok; dar ekranda alt çubuk; `/eslestir` AI Asistan sekmelerinden açılıyor; AI Asistan'da yazma kutusunun altında hazır görevler
- Satıcı Firmam: ürün ekleme öne çıktı (sol menü tepesinde bakır "Ürün ekle / Katalog aktar" kartı, genel bakışın başında iki büyük seçenek). Ana sayfa arama: "AI ile sor" sekmesi kalktı, arama satırında belirgin AI Asistan butonu
- Okunurluk: küçük başlıklar (eyebrow) ve tablo başlıkları koyu, kalın, sans; KPI kartları ikonlu, büyük değerli, trend rozetli; alıcı ve satıcı genel bakışında "Kontrol paneli" kutusu (canlı saat)
- **Katalog aktarma canlı:** PDF ölçü tablolu kataloglar (Muzaffer 63 MB, 25 sayfa → 68 koleksiyon grubu, 265 ürün, 20 sn): ad + G/D/Y ölçü + koleksiyon fotoğrafı konumdan okunur, fotoğraflar `/media` altında; Muse (gerçek model varsa) başlık/açıklama yazar, ürün olmayanı eler; fiyat uydurulmaz ("Boş fiyatlara öneri yaz" piyasa/kategori ortası). WooCommerce siteleri (okankoltuk.com) mağaza API'siyle tüm sayfalar + 6 görsel. Mobilya anahtar kelimeleriyle kategori, "3'lü koltuk" koli sayılmaz. Sınır 70 MB, 400 ürün
- Gereksizler silindi: eski katalog fotoğrafları (398 dosya, ~42 MB), tekstil/gıda tohum dosyaları, eski kök uygulama
- **KVKK:** yasal metinler (`/yasal`: Aydınlatma, Açık Rıza, Üyelik, Çerez, Ticari İleti), kayıtta zorunlu onaylar + isteğe bağlı açık rızalar (varsayılan kapalı), "Gizlilik ve izinler" ekranı (aç/kapat + geçmiş), onay kayıtları silinmeyen tabloda. Yapay zekâ rızası yoksa modele hiç gidilmez (ajan ekranında tek tık rıza kartı); sohbet analizi iki tarafın da rızasıyla. Çerez bilgilendirmesi, sayfa altı yasal bağlantılar. Şirket bilgileri `packages/shared/src/legal.ts` içinde köşeli parantezle bekliyor; metinler avukata onaylatılmalı
- CORS düzeltmesi: tarayıcıdan PUT/PATCH engelleniyordu (satıcı IBAN ve stok güncelleme dahil)
- **Güvenlik:** OWASP API Top 10 / ASVS / PCI DSS'e göre 77 uç incelendi, canlı saldırı denendi. Düzeltildi: istek sınırı (giriş, kayıt, teslim PIN'i, AI), ücretsiz paket yükseltme, `NODE_ENV` unutulunca açık kalan ödeme simülasyonu, aynı vergi no ile kendi ürününü alma, kapanmış talep sızıntısı, CORS, güvenlik başlıkları, JWT algoritması, giriş zamanlama sızıntısı. `docs/GUVENLIK.md`

## Sırada
- [ ] Model anahtarı (`.env`: `AI_*` Muse, `AI_FALLBACK_*` Claude) → gerçek modelle bir tur dene
- [ ] Demo akışını 3 kez prova et
- [ ] Deck + 2 dk video

## Notlar
- Çalıştırma: `cd PLATFORM && npm install && npm run dev:api` ve ayrı terminalde `npm run dev:web` → http://localhost:3000
- Hızlı giriş: `admin/admin` (Kerem), `satici/satici` (Demir Ahşap), `uretici/uretici` (Ayşe)
- Model yokken: `.env` içine `AI_PROVIDER=mock` → sepet ajanı ve ilan da çalışır; ConnectUs özellikleri kural yedeğiyle çalışır
- Eski demo verisi varsa API ilk açılışta bir kez sıfırlar
- HS tablosu resmî GTİP'ten kontrol edilmeli

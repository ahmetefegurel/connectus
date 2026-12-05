# ConnectUs · İlerleme

Son güncelleme: 5 Aralık 2026, 12:30 · Meta & YTU Startup House Student Hackathon 2026

## Bağlam

**Ne yapıyoruz:** Tekstil üreticilerini (İstanbul + Bursa) doğrulayıp alıcı firmalarla doğrudan eşleştiren B2B web uygulaması. Üretici kendini bir kez AI'a anlatır ve belgeleriyle kanıtlar; alıcı tek cümlelik talep yazar, doğrulanmış üreticileri ve neden uygun olduklarını görür, teklif alır.

**Case:** A3: Economy & Productivity. Kariyer modu kodlanmıyor; sunumda "aynı motor, ikinci şablon" olarak anlatılacak.

**Demo hikâyesi:** Ayşe (Bursa Limonlu Örme, üretici) ürünlerini yazar, kısa bir sohbetle profilini doldurur, sertifikasını yükler. Kerem (Kuzey Basic Giyim, alıcı) "Ayda 5.000 adet %100 pamuk baskılı basic tişört, OEKO-TEX sertifikalı, teslim İstanbul, 6 hafta." yazar, Ayşe'yi uygun üreticiler arasında görür. Ayşe teklif verir, Kerem teklifleri karşılaştırır.

**İlke:** Karar kodda, AI akışın içinde. Filtreler, skor formülleri ve tutarlılık kuralları deterministik kod; model serbest metni ve görseli yapılandırır, eksik bilgiyi sorar, gerekçe yazar. Her AI noktasının bir yedeği var, model düşerse demo çalışmaya devam eder.

**Takvim:** Checkpoint #2 Cmt 20:00 · Kod dondurma Paz 11:30 · Teslim Paz 12:30 (son 13:00) · Sunum 14:00

**Teslimler:** Public GitHub repo (MIT, README + Model Usage), 8-15 slayt deck (kapakta A3), canlı demo.

## Mimari

| Katman | Seçim |
|---|---|
| Uygulama | Next.js 16.5 (App Router) + TypeScript + Tailwind, Vercel'de (`arn1`, Stockholm) |
| AI | Vercel AI SDK v7, Vercel AI Gateway |
| Modeller | Claude Sonnet 5.5 ana model; Muse Glimmer 30B görev bazlı (`MUSE_TASKS=rfq,hs,explain`); embedding `openai/text-embedding-3-small` (1536) |
| Veri | Supabase Postgres + pgvector (eu-north-1, transaction pooler 6543), ORM yok (`postgres` sürücüsü) |
| Test | vitest (22 test) |

**AI kullanım noktaları**

| # | Görev | Model | Teknik | Yedek |
|---|---|---|---|---|
| 1 | Alıcı talebini ayrıştırma | Muse → Claude | Structured output (`Rfq`) | Kural tabanlı ayrıştırıcı |
| 2 | HS kodu seçimi | Muse → Claude | Retrieval (pgvector) + aday listesiyle sınırlı seçim | Benzerlik sırası |
| 3 | "Neden uygun" cümleleri | Muse → Claude | Olgulardan cümleleştirme | Kalıp cümle |
| 4 | Ürün tarifini bölme | Muse → Claude | Structured output | Virgül / "ve" ile bölme |
| 5 | Keşif görüşmesi | Claude | Tool calling ajanı (5 tool), akışlı | Sabit soru sırası + cevap ayrıştırıcı |
| 6 | Keşif özeti | Claude | Structured output (`DiscoverySummary`) | Kalıp anlatı |
| 7 | Belge analizi | Claude (Muse smoke'u geçerse Muse) | Görsel girdi + structured output (`DocExtract`) | — (S5) |

Her çağrı `llm_calls` tablosuna yazılıyor: model, süre, token, maliyet, yedek kullanıldı mı.

## Yapılanlar

- [x] **S0 Kurulum:** Next.js iskeleti, MIT lisansı, `.env.example`, yerel fontlar
- [x] **S1 Model katmanı:** Sağlayıcı seçimi (gateway / openrouter / together), görev → model yönlendirmesi, Muse → Claude yedeği, 5 testli smoke betiği
- [x] **S2 Veri katmanı:** 11 tablolu şema (Supabase'de kurulu), 92 HS kodu, 25 kurgusal üretici, 5 kurgusal alıcı (Supabase'e yüklü)
- [x] **S2 RFQ ayrıştırma + HS önerisi:** model + kural yedeği, retrieval (vektör / kelime)
- [x] **S3 Eşleştirme motoru:** sert filtreler + okunur elenme nedenleri, S ve G formülleri, gerekçe cümleleri, `matches` tablosu
- [x] **Alıcı ekranı** (`/alici`): talep → çipler → HS → sıralı üreticiler (S, G, rozetler, gerekçe) → katlanır elenenler; her adımda hangi model ya da yedek çalıştı
- [x] **S4 Üretici ekranı** (`/uretici`): ürün tarifi → HS önerisi → onay; keşif sohbeti (akışlı, 5 tool); sağda canlı dolan profil kartı ve güven skoru; bitince profil yayında ve alıcı aramasında çıkıyor
- [x] Karanlık modda okunmama sorunu giderildi (sabit renkli kabuk)
- [x] Supabase projesi, AI Gateway ve OpenRouter anahtarları alındı

## Yapılacaklar

- [ ] **Model erişimi:** Vercel'e kart ekleyip bütçe limiti koy ya da başka bir anahtar bul → `npm run smoke`, `npm run embed`. Şu an tüm AI noktaları yedekle çalışıyor. **Checkpoint #2'den önce şart.**
- [ ] **GitHub push** (`git push -u origin main`) ve **Vercel deploy** (env değişkenleriyle)
- [ ] **S5 Belge analizi:** belge yükleme (Supabase Storage), görselden `DocExtract`, tutarlılık kuralları (unvan, geçerlilik, kapsam, kapasite ±%20), güven skoru artışı, "ÖRNEK BELGE" ibareli 3 demo belgesi (biri bilerek tutarsız)
- [ ] **S6 Teklif akışı:** üretici isimsiz talebi görür ve teklif verir; alıcı teklif tablosu (+ tohumdan 2 teklif)
- [ ] **S7 Şeffaflık paneli:** her ekranda sağdan açılan panel, `llm_calls`'tan çağrılar, tool'lar, JSON, süre, maliyet
- [ ] Uçtan uca demo akışını 3 kez canlı URL'de koşmak (Checkpoint #2, 20:00)
- [ ] **S8 Sağlamlaştırma:** hata / boş durumlar, `npm run demo:reset`, mobil genişlik
- [ ] **S10 README:** canlı link, ekran görüntüleri, mimari, Model Usage, ölçülen maliyet
- [ ] Deck: kapakta A3, problem, çözüm, demo, iş modeli, pazar, rekabet (ekip arkadaşları)

## Atlananlar ve ertelenenler

| Konu | Durum | Neden |
|---|---|---|
| Kariyer modu | Kodlanmıyor | Tek geliştirici; sunumda tek slayt |
| shadcn/ui bileşenleri | Ekranlar düz Tailwind | Claude'un çalışma ortamı shadcn kayıt sunucusuna erişemiyor; Efe'nin makinesinde kurulu, ileride geçilebilir |
| Gerçek giriş sistemi | Yok | Brief istemiyor; demo kişileri (Ayşe, Kerem) sabit |
| Operatör onay ekranı | Should, S5 sonrası | Süre kalırsa |
| Teklif karşılaştırma AI kartı | Should | Teklif tablosu önce |
| Anonim alıcı modu | Should | Şema hazır (`rfqs.anonymous`), arayüz yok |
| Sesli keşif (Muse Voice Transcribe) | Could | En son, vakit kalırsa |
| `DEMO_REPLAY` modu | Could | Kural yedekleri Wi-Fi kesintisinde kısmen aynı işi görüyor |
| 12 haneli GTİP | Hackathon sonrası | Pilotta HS 6 hane |
| Ödeme, escrow, lojistik | Hackathon sonrası | Deck'te yol haritası |

## Bilinen sorunlar ve notlar

- HS tablosu resmî GTİP cetvelinden henüz kontrol edilmedi (içerik kişisi kontrol etmeli).
- Kod teslimi: Claude GitHub App kurulu olmadığı için Claude push edemiyor; kod yama dosyası (`git am -3 <dosya>.patch`) olarak geliyor.
- `.env.local`'da `=`'in sağında yalnızca açıklama kalırsa değer boş sayılır; kontrol: `awk -F= '{print $1, length($2)}' .env.local`
- Yerel test: `npm run demo:rfq` alıcı akışını terminalden çalıştırır.

## Komutlar

| Komut | İş |
|---|---|
| `npm run dev` | Yerel geliştirme (http://localhost:3000) |
| `npm run db:schema` | Şemayı kurar (tekrar çalıştırmak güvenli) |
| `npm run seed` | Tohum verisini yükler; demo verisini de sıfırlar |
| `npm run embed` | HS ve üretici embedding'leri (anahtar gerekir) |
| `npm run smoke` | Model erişim testi |
| `npm run demo:rfq` | Alıcı akışını terminalden dener |
| `npm test` | Birim testleri |

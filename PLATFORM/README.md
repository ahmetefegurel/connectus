# Al Götür — Yerli 1688

Mobilya ve hırdavat için AI merkezli B2B toptan pazar yeri: İnegöl, Kayseri, Ankara Siteler, Masko, Konya OSB ve Perşembe Pazarı'ndaki üretici ve toptancıyı mobilya mağazası, otel/ofis proje firması, mobilya atölyesi ve nalburla buluşturur. Demo kataloğu 17 kategoride yaklaşık 95 ürün ve 15 satıcıdan oluşur (mobilya: koltuk, masa-sandalye, yatak odası, yatak-baza, ofis, mutfak-banyo, kafe-bahçe; hırdavat: vida-cıvata, menteşe-ray-kulp, kilit-kapı, el ve elektrikli aletler, boya-silikon, elektrik, tesisat, levha). Fotoğraflar Wikimedia Commons'tan özgür lisanslı ([docs/FOTOGRAF_KAYNAKLARI.md](docs/FOTOGRAF_KAYNAKLARI.md)). Ürün kararları [docs/KARARLAR.md](docs/KARARLAR.md) dosyasında.

Hackathon case: **A3 — Economy & Productivity.** Bir otel projesi için 120 sandalye arayan firma bugün İnegöl'ü telefonla tek tek arıyor; hangi atölyenin gerçekten E1 belgeli olduğunu, kapasitesinin yetip yetmeyeceğini bilemiyor. Küçük atölye de büyük alıcıya görünmüyor. Al Götür'de:

- **Alıcı** talebini tek cümleyle yazar ("Otel restoranı için 200 döşemeli ahşap sandalye, E1 belgeli, 30 günde Ankara'ya"). **AI** formu doldurur, GTİP/HS kodunu seçer; **eşleştirme motoru** üreticileri ürün grubu, kapasite, minimum sipariş, belge, termin ve bölgeye göre süzer, uyum skoruyla sıralar ve elenenlerin nedenini gösterir.
- **AI Mod** (`/ajan`): ürün bul ve sepet (tool calling ajanı), tedarikçi karşılaştırma, tedarikçi denetimi, AI pazarlık.
- **Üretici** profilini **profil asistanıyla** sohbet ederek doldurur; sertifikasını yükler, **vision modeli** belgeyi okur, **kurallar** profille tutarlılığı kontrol eder ve **güven skoru** güncellenir. **AI Asistan** uygun talepleri, güvenini artıracak adımları ve teklif fiyat aralığını gösterir. Katalog aktarma ve mesaj taslağı da AI ile.
- Ödeme lisanslı PSP'de bekletilir (escrow), alıcı teslim aldığını onaylayınca satıcıya geçer.

## Yapı

```
packages/shared      İş kuralları (saf TS, testli): VKN/TCKN, seri/koli kademeli fiyat, KDV,
                     hakediş (komisyon/stopaj), sipariş durum makinesi, bloke süresi, mesaj maskeleme, kargo listesi
apps/api             Fastify modüler monolit + Drizzle ORM + PostgreSQL
  src/modules/       identity · catalog · trade (checkout, sipariş, itiraz, hakediş, defter) · messaging · admin · ai · rfq
  src/modules/ai/    llm.ts (OpenAI uyumlu adaptör) · router.ts (Muse önce, Claude yedek) · run.ts (ai_runs, kural yedeği)
                     search.ts (hibrit retrieval) · features.ts (ajan, ilan, mesaj)
  src/modules/       ConnectUs AI katmanı: hs (GTİP/HS) · match (filtre, S ve G skoru, belge tutarlılığı, talep ayrıştırma)
                     docs (belge AI kontrolü) · profile (profil asistanı) · aimode (karşılaştırma, denetim, pazarlık, üretici asistanı)
  src/integrations/  PSP / kargo / GİB adaptör arayüzleri + mock'lar
  drizzle/           SQL migration'ları
apps/web             Alıcı responsive web (Next.js) + satıcı ürün stüdyosu ve mesajlar (AI ekranları)
apps/seller-mobile   Satıcı mobil uygulaması (Expo, ayrı npm projesi)
```

## Çalıştırma

Gereken tek şey Node 20+. Postgres kurmanıza gerek yok: `DATABASE_URL` boşsa API gömülü Postgres (PGlite) ile `apps/api/.data/` altında çalışır ve ilk açılışta demo verisini yükler.

```bash
npm install
```

```bash
npm run dev:api
```

```bash
npm run dev:web
```

Web: http://localhost:3000, API: http://localhost:4000

Testler (iş kuralları + uçtan uca API akışı):

```bash
npm test
```

Gerçek Postgres ile: `.env.example` dosyasını `.env` olarak kopyalayıp `DATABASE_URL` girin. Migration'lar açılışta otomatik uygulanır. Şema değişikliğinden sonra `npm run db:generate`.

### Demo hesaplar (yalnızca yerel geliştirme)

Hızlı giriş: `admin` / `admin` → alıcı (Kerem, otel-ofis proje firması), `satici` / `satici` → Demir Ahşap Mobilya (İnegöl), `uretici` / `uretici` → Öztürk Ahşap Atölyesi (Ayşe, doğrulama bekliyor; profil asistanı ve belge kontrolü demosu). Yalnızca geliştirme modunda (`ENABLE_DEV_ROUTES`) açıktır, prod'da reddedilir.

Şifre: `Demo12345!` (bkz. `apps/api/src/seed-data.ts`, katalog `seed-catalog.ts`)

| Rol | E-posta |
|---|---|
| Alıcı (otel ve ofis proje firması, Ankara) | proje@tedarikhub.test |
| Satıcı, masif ahşap mobilya üreticisi, E1/ISO 9001 belgeli | demir-ahsap@tedarikhub.test |
| Satıcı, mobilya aksesuarı toptancısı | kaya-aksesuar@tedarikhub.test |
| Satıcı, doğrulama bekleyen atölye | ozturk-atolye@tedarikhub.test |
| Operasyon (admin API) | ops@tedarikhub.test |

Gömülü veritabanında eski (tekstil/gıda) demo verisi varsa API ilk açılışta bir kez sıfırlayıp mobilya-hırdavat kataloğunu yükler.

Belge kontrolü için örnek belgeler: `apps/web/public/ornek-belgeler/` (E1 belgesi, kapasite raporu, bilerek tutarsız belge). Yeniden üretmek için `python3 scripts/make_demo_docs.py apps/web/public/ornek-belgeler apps/api/src/modules/docs/demo-docs.ts`.

### Geliştirme simülasyonları

`ENABLE_DEV_ROUTES` (prod dışında varsayılan açık):
- `POST /dev/psp/complete/:checkoutId`: 3D Secure onayı veya havalenin havuza düşmesi
- `POST /dev/carrier/deliver/:orderId`: kargo API'sinden "teslim edildi" bilgisi
- `POST /dev/jobs/auto-release`: kabul penceresi dolan siparişleri otomatik onayla
- `POST /dev/vade/odeme/:planId`: finansman ortağından "vadeli borç ödendi" bildirimi
- `POST /dev/jobs/vade`: vade hatırlatma ve gecikme takibi

## Mimari

Genel mimari diyagramı ve bir talebin uçtan uca yolculuğu kök [README](../README.md#mimari) dosyasında (Mermaid).

İlke: **model karar vermez, araç çağırır.** Fiyat, KDV, minimum sipariş ve stok kontrolü deterministik fiyat motorunda (`packages/shared/src/pricing.ts`) yapılır. Model yalnızca bu araçları seçer ve sonuçları açıklar. Ajanın önerdiği sepet tutarı, ödemede tahsil edilen tutarla aynı koddan gelir.

## Model Usage

| | |
|---|---|
| Birincil model | **Meta Muse Glimmer**, OpenAI uyumlu `/chat/completions` ucu üzerinden (`AI_BASE_URL`, `AI_MODEL`) |
| Görsel model | `AI_VISION_MODEL` (boşsa `AI_MODEL`). Görsel girişi `image_url` content part olarak gönderilir |
| Embedding | `AI_EMBED_MODEL` (isteğe bağlı), `/embeddings` ucu. Yoksa retrieval anahtar kelimeyle çalışır |
| Yedek model | **Claude** (`AI_FALLBACK_*`). Her istek önce Muse'a gider; hata verirse aynı istek Claude'a gider. Kredi/yetki hatasında Muse 5 dakika atlanır (`router.ts › FallbackLlm`) |
| Kural yedeği | Model hiç yoksa ConnectUs özellikleri (talep ayrıştırma, HS, eşleşme gerekçesi, profil asistanı, belge okuma, karşılaştırma, denetim, pazarlık, teklif notu) kurallarla çalışır (`run.ts › withAi`). Demo internetsiz de akar |
| Sağlayıcı bağımsızlığı | `apps/api/src/modules/ai/llm.ts` tek adaptör. OpenAI uyumlu herhangi bir uç (Muse Glimmer, OpenRouter, Vercel AI Gateway, vLLM, Together vb.) env değişkeniyle takılır |

| Özellik | Teknik | Nerede |
|---|---|---|
| **Tedarik ajanı** (alıcı) | **Tool calling**: `search_products`, `get_product`, `quote`, `propose_cart`; en fazla 8 adımlık döngü. Model fiyat uyduramaz: `quote` motoru MOQ/kademe hatası döndürür, model düzeltip tekrar dener | `features.ts › runSourcingAgent`, `POST /ai/agent`, web `/ajan` |
| **Retrieval** | Hibrit arama: 0.7 × embedding kosinüs + 0.3 × anahtar kelime (Türkçe ek ayıklama: "sandalyeler" → "sandalye"); bütçe, üretici rozeti, kategori, renk filtreleri | `search.ts › hybridSearch` |
| **Mesaj cevap taslağı** (satıcı) | Structured output (`reply`, `intent`, `facts_used`); sistem mesajına sohbetteki ürünün kademe ve stok bilgisi katalogdan eklenir (grounding) | `features.ts › suggestReply`, `POST /ai/conversations/:id/suggest-reply` |
| **Katalog okuma** (satıcı) | **Vision + structured output** (`catalog_extract` şeması): fiyat listesi/katalog fotoğrafı doğrudan görsel modele gider; PDF ve web sayfası metni parçalara bölünüp paralel yapılandırılır. Arama motorunun emin olamadığı ürünler tek bir çağrıyla modele sınıflandırılır (`catalog_categorize`). Model yoksa/test modunda Tesseract OCR + kurallı ayrıştırıcı | `catalog-import/service.ts`, `POST /seller/catalog-import/*`, web `/satici/katalog-aktar` |
| **Akıllı satıcı eşleştirme** (alıcı) | Structured output (`match_intent`): serbest metinden ürün ailesi, adet, kalite ve **öncelik etiketleri** çıkar. Model yalnızca etiketi seçer; etiketten sıralama ağırlığına geçiş kodda sabit ve açıklanabilir. Model yoksa/test modunda kurallı ayrıştırıcı | `karne/intent.ts`, `POST /karne/eslestir`, web `/eslestir` |
| **Örtük kaçak tespiti** | Regex somut bilgi (IBAN, telefon, e-posta) bulamazsa model niyeti sınıflandırır (structured output, 4 sn zaman aşımı, hata durumunda mesaj yine iletilir). Güven ≥ 0.7 ise kullanıcı uyarılır, mesaj engellenmez | `features.ts › classifyLeakage`, `messaging/routes.ts` |

**ConnectUs AI katmanı** (karar her zaman kodda; model çıkarır, sınıflandırır, cümleleştirir):

| Özellik | Teknik | Nerede |
|---|---|---|
| **Talebi yazıyla anlat** (alıcı) | Structured output (`rfq_parse`): ürün, miktar, birim, periyot, belge (E1/FSC/TSE/CE/ISO), şehir, termin, hedef fiyat, eksik alan + tek netleştirme sorusu. Metindeki talimatlar veri sayılır | `match/rfq-parse.ts`, `POST /ai/rfq-parse`, web `/hesabim/teklifler` |
| **GTİP/HS kodu** | Retrieval + kısıtlı seçim: tablodan (mobilya 94. fasıl, hırdavat 73/82/83/84, levha, kimyasal; 68 kod) kelime araması adayları getirir, model yalnızca bu adaylardan seçer (Zod `enum`); uydurulmuş kod şemaya takılır | `hs/hs.ts`, `GET /hs/suggest` |
| **Eşleştirme** | Sert filtre (HS ilk 4 hane / kategori, kapasite, MOQ, belge, termin, teslim bölgesi; her ret okunur nedenle) → **S = 0,35 ürün + 0,25 kapasite + 0,25 G + 0,15 metin benzerliği** → model gerekçe cümlesi (`match_explain`) | `match/engine.ts`, `GET /rfqs/:id/matches`, satıcı `GET /seller/rfqs` (uyum skoru) |
| **Güven skoru G** | **G = 0,30 kimlik + 0,30 belge-beyan tutarlılığı + 0,20 belge geçerliliği + 0,20 profil doluluğu**, tamamen kod | `match/trust.ts`, `match/load.ts`, `GET /orgs/:id/trust` |
| **Belge AI kontrolü** | **Vision + structured output** (`doc_extract`): unvan, belge no, geçerlilik, kapsam, aylık kapasite, okunabilirlik, gömülü talimat. Tutarlılık kararını kurallar verir (unvan benzerliği, süre, kapsam, beyan, kapasite ±%20, talimat). Model yoksa OCR + kurallar; demo belgeleri için kayıtlı çıkarım | `docs/check.ts`, `match/consistency.ts`, `POST /seller/ai-documents`, web `/satici/profil-ai` |
| **Profil asistanı** | **Tool calling**: `get_profile`, `update_profile` (değer kodda doğrulanır), `flag_inconsistency`, `finish_profile`. Model yoksa sabit soru sırası + cevap ayrıştırıcı | `profile/assistant.ts`, `POST /seller/profile-assistant` |
| **AI Mod: karşılaştırma** | Olgular koddan (teklif, S, G, kapasite oranı, belgeli/beyan, geçmiş); model artı/eksi, öneri ve sorulacaklar yazar (`supplier_compare`), önerdiği id geçerli değilse kural yedeği | `aimode/buyer.ts`, `POST /ai/compare`, web `/ajan?mod=karsilastir`, talep sayfası |
| **AI Mod: denetim** | Kimlik, rozet, belge kontrolleri, kapasite, geçmiş → model değerlendirme, risk ve soru listesi (`supplier_vet`) | `POST /ai/vet`, web `/ajan?mod=denetim` |
| **AI Mod: pazarlık** | Karşı teklif kodda hesaplanır (hedef fiyat, diğer teklifler, satıcının kendi katalog kademesi); model mesaj taslağı yazar (`negotiate`); gönderme kararı kullanıcıda | `POST /ai/negotiate`, web `/ajan?mod=pazarlik` |
| **Üretici AI Asistanı** | Fırsatlar (uyum skoru), profil sağlığı (G'yi artıracak adımlar, puan karşılığıyla), teklif asistanı (fiyat aralığı, termin, not `offer_note`) | `aimode/seller.ts`, web `/satici/ai`, talepler sayfasında “AI ile öner” |

Her model çağrısı `ai_runs` tablosuna (özellik, cevap veren model ve sağlayıcı, yedek kullanıldı mı, kural yedeği mi, süre, token, tahmini maliyet, girdi/çıktı) yazılır; üst menüdeki **AI paneli** bunu canlı gösterir. Testler (`apps/api/src/ai.test.ts`) gerçek bir tool-calling modelin adımlarını taklit eden senaryolu sahte modelle ajan döngüsünü, onarım turunu, yetki ve 503 yollarını doğrular.

AI'ı açmak için `.env` içine (Muse Glimmer'ı OpenRouter ile bağlama, süre ve maliyet ölçümleri: [docs/MUSE_KURULUM.md](docs/MUSE_KURULUM.md)):

```bash
AI_BASE_URL=https://<muse-glimmer-ucu>/v1
AI_API_KEY=<anahtar>
AI_MODEL=<model-adı>
# isteğe bağlı yedek (Claude)
AI_FALLBACK_BASE_URL=https://<openai-uyumlu-uç>/v1
AI_FALLBACK_API_KEY=<anahtar>
AI_FALLBACK_MODEL=<claude-model-adı>
```

AI yapılandırılmamışsa pazaryerinin geri kalanı ve ConnectUs özellikleri (kural yedeğiyle) çalışır; tedarik ajanı ve mesaj taslağı açıklayıcı bir mesaj gösterir.

**Test modu:** `.env` içine `AI_PROVIDER=mock` yazılırsa API, gerçek model yerine kurallı bir sahte model (`apps/api/src/modules/ai/mock-llm.ts`) kullanır. Araçlar, fiyat motoru ve retrieval gerçek kodla çalışır; sahte model görseli analiz etmez. Arayüzde "AI test modu" rozeti görünür. Yalnızca geliştirme ve arayüz testi içindir.

## Gelir modeli: satıcı paketleri

1688'in 诚信通 ve Alibaba'nın Gold Supplier üyeliğinin yerel karşılığı. Platform iki kalemden kazanır: tamamlanan siparişten hizmet bedeli ve satıcı üyeliği. Paket yükseldikçe komisyon düşer, limitler ve görünürlük artar. Tanım tek yerde: `packages/shared/src/membership.ts`.

| | Başlangıç | Gümüş Tedarikçi | Altın Tedarikçi |
|---|---|---|---|
| Ücret (KDV hariç) | Ücretsiz | ₺1.490/ay (yıllıkta ₺1.190) | ₺3.990/ay (yıllıkta ₺3.190) |
| Hizmet bedeli | %3 | %2,5 | %2 |
| Yayındaki ürün | 25 | 200 | Sınırsız |
| Aylık teklif (RFQ) | 10 | 60 | Sınırsız |
| Arama sıralaması | Standart | ×1,15 | ×1,30 |
| Rozet, vitrin | — | Gümüş rozeti | Altın rozeti + ana sayfa vitrini |

- Limitler sunucuda uygulanır (`modules/membership/routes.ts`: `assertCanPublish`, `assertCanQuote` → `403 PLAN_LIMIT`).
- Sıralama çarpanı alaka puanıyla çarpılır: alakasız ürünü öne taşımaz, eşit alakada paketli satıcıyı öne alır.
- Satıcı Merkezi › Üyelik Paketim son 30 günlük satışa göre her paketin aylık toplam maliyetini (üyelik + komisyon) hesaplar ve hangisinin daha ucuz olduğunu gösterir. Herkese açık paket sayfası: `/uyelik`.
- Demo'da ödeme mock: abonelik tutarı kayıtlı kartla tahsil edilmiş sayılır. Gerçekte PSP'nin abonelik API'si kullanılır.

## Satıcı kârlılık tablosu ve vergi asistanı

Satıcı Merkezi › Finans › Kârlılık ve Vergi (`GET /dashboard/seller/pnl?days=30|90|365`, `apps/api/src/modules/finance/pnl.ts`):

- **Gelir tablosu:** brüt satış → iade → KDV → net satış → SMM (ürün maliyeti; girilmemişse %72 varsayılır) → brüt kâr → platform hizmet bedeli, ödeme işlem bedeli, üyelik, kargo/ambalaj, sabit gider → **FAVÖK** → amortisman → FVÖK → vergi → net kâr. Hakedişi yapılmış siparişte gerçek kesintiler, yapılmamışta aynı `computeSettlement` formülüyle tahmin kullanılır.
- **Göstergeler:** brüt/FAVÖK/net marj, nakde dönüş süresi, bekleyen hakediş, tekrar eden alıcı oranı, itiraz oranı.
- **Vergi asistanı** (`packages/shared/src/tax.ts`): dönem kârını yıllığa çevirip şahıs (artan oranlı gelir vergisi, 2025 tarifesi) ve Ltd. (%25 kurumlar vergisi) yükünü karşılaştırır, şirketleşme eşiğini hesaplar, gider yazılabilen kalemleri ve mahsup edilecek %1 stopajı gösterir. Bilgilendirme amaçlıdır.
- Satıcı sabit gider, lojistik oranı, amortisman ve vergi tipini girer (`POST /seller/finance-settings`). Ürün maliyeti (`products.unit_cost`) yalnızca satıcıya döner.

## Arama motoru

Deterministik, dış servis gerektirmeyen arama (`apps/api/src/modules/catalog/search-engine.ts`). Elasticsearch/Lucene'in temel adımlarının küçük bir uygulaması:

1. **Normalleştirme:** Türkçe küçük harf + katlama (İ/ı, ş, ğ, ü, ö, ç), noktalama temizliği.
2. **Kök bulma:** hafif Türkçe ek budayıcı (`sandalyeler` → `sandalye`, `menteşeleri` → `menteşe`).
3. **Kavram sözlüğü:** `nalbur` → Hırdavat sektörü; `çekyat`, `berjer`, `chester` → koltuk ve kanepe; `ray` → mobilya aksesuarı; `otel`, `kafe`, `teras` → kafe ve bahçe mobilyası gibi eş anlamlılar ve üst kavramlar.
4. **Yazım düzeltme:** sözlükteki terimlere Damerau-Levenshtein uzaklığı (4–6 harfte 1, 7+ harfte 2 hata) ve önek eşleşmesi. Arayüz "Bunu mu demek istediniz" gösterir.
5. **Sıralama:** alan ağırlıklı BM25 (başlık 3, kategori 2,2, özellikler 1,4, satıcı 1, açıklama 0,8; k1 = 1,2, b = 0,75), kavram eşleşmesine bonus. Önce tüm kelimeleri karşılayanlar, hiçbiri yoksa "kelimelerden biri" moduna düşer.

Ana sayfadaki arama kutusu yazarken `/search/suggest` ile ürün ve kategori önerir. Satıcı rolündeki kullanıcı aynı kutuda ürün yerine alıcı taleplerini (RFQ) arar.

## Sipariş akışı

```
Sepet → /checkout (satıcı başına sipariş) → PSP (3DS / sanal IBAN) → webhook → PAID_HELD (bloke)
  → satıcı e-Fatura ETTN ekler (zorunlu) → kargo (takip no) / ambar (fiş fotoğrafı)
  → teslim: kargo API | ambar/araçta alıcının 6 haneli PIN'i | alıcı onayı
  → DELIVERED: kabul penceresi (satıcı geçmişine göre 7 gün → 48 saat)
      ├─ "Malı eksiksiz teslim aldım" veya süre dolunca → hakediş → COMPLETED
      └─ itiraz (eksik/yanlış/ayıplı + açılış videosu) → yalnızca itiraz tutarı blokede, kalan hemen aktarılır
           → operasyon kararı → kısmi/tam iade + kalan aktarım → COMPLETED
```

Hakediş = brüt − platform hizmet bedeli (KDV hariç tutar üzerinden, satıcının paketine göre %3 / %2,5 / %2) − bedelin KDV'si − kart işlem bedeli (havalede 0) − %1 stopaj. Taksit vade farkı alıcıya ayrı satırda gösterilir ve alıcı öder. Her para hareketi çift taraflı deftere (`ledger_entries`) yazılır. Para platform hesabına girmez, PSP'de bloke durur.

## Katalog aktarma

Satıcı ürünlerini tek tek girmez; mevcut kataloğunu verir, kontrol eder, tek tuşla yayınlar (`/satici/katalog-aktar`).

| Kaynak | Nasıl okunur |
|---|---|
| Web sitesi | Shopify `/products.json`, WooCommerce Store API, schema.org JSON-LD (Product/ItemList), Open Graph; liste sayfasında ürün bağlantıları gezilir (en fazla 24). Hiçbiri yoksa sayfa metnini model yapılandırır |
| PDF katalog | `unpdf` ile metin, sonra model. Taranmış PDF için sayfa görseli istenir |
| Fotoğraf / ekran görüntüsü | Görsel model (Muse). Model yoksa Türkçe Tesseract OCR |
| Excel / CSV | Tarayıcıda okunur (`read-excel-file`); "Ürün adı, Birim fiyat, Koli içi, Stok kodu" gibi başlıklar otomatik eşleşir, üstteki başlık satırları atlanır |

Çıkarılan her ürün için: Türkçe fiyat biçimi (`1.250,00 TL`), paket yapısı (koli içi, `12'li`, S-XL seri, 25 kg çuval; kg/litre ambalaj fiyatı birim fiyata çevrilir), arama motoruyla kategori oylaması, aynı kategorideki benzer ilanlardan piyasa fiyat aralığı ve mağazadaki benzer ürün uyarısı. Yayında paket sınırı aşılırsa fazlası taslak kaydedilir. Web adresleri SSRF korumalı çekilir (yalnızca http/https, özel ağ adresleri kapalı, boyut/süre sınırı, yönlendirmeler tek tek denetlenir; geliştirmede `IMPORT_ALLOW_PRIVATE`).

Demo dosyaları: `apps/web/public/demo/` (örnek tedarikçi sitesi, Excel/CSV, PDF katalog, fiyat listesi fotoğrafı; hepsi kurgusal).

## Satıcı karnesi ve akıllı satıcı eşleştirme (mobilya hırdavatı)

Alıcı ne istediğini kendi diliyle yazar: *"10000 tane A kalite mobilya tekeri istiyorum, başım ağrımasın, satıcıyla anlaşabileyim"*. Sistem geçmiş pazarlık sohbetlerinden her satıcı için gizli bir karne çıkarır ve isteğe göre sıralar (`/eslestir`, kod `apps/api/src/modules/karne`).

**ConnectUs talep eşleştirmesinden farkı:** o, üreticinin *yapabildiğine* bakar (ürün grubu, kapasite, MOQ, belge, termin, bölge) ve uymayanı eler. Karne, satıcının *pazarlıkta ve teslimde nasıl davrandığına* bakar (sözünde duruyor mu, iade çıkıyor mu, pazarlığa açık mı, stok yetmeyince çözüm buluyor mu). İkisi birbirini tamamlar: karne satıcıları `capability` alanıyla ConnectUs eşleştirmesinde de görünür; ConnectUs'un satıcıları da karne eşleştirmesinde sohbet geçmişi olmadığı için "Yeni satıcı" olarak yer alır.

1. **İstek ayrıştırma:** ürün ailesi (teker, ayak, menteşe, ray, amortisör, kulp, vida, sünger, kumaş, levha), adet ("10 bin", "10.000", "on bin"), kalite ve öncelikler. "Başım ağrımasın" → sorunsuz teslim + termin + platform içi güven; "anlaşabileyim" → pazarlığa açıklık + anlaşmaya varma; "ucuz" → fiyat; "acil" → hız + termin; "muadil de olur" → çözüm üretme; "tek yerden" → çeşitlilik. 5.000 adet üstünde büyük sipariş deneyimi ağırlaşır.
2. **Satıcı karnesi** (`karne/score.ts`): yalnızca platformun gerçekten bildiği şeylerden hesaplanır: mesaj metni, zaman damgası, sipariş/teslim/iade kaydı, katalog. Her metrik Beta öncülüyle yumuşatılır; az verili satıcı ortalamaya çekilir ve **"Yeni satıcı"** rozeti alır.

   | Metrik | Nasıl ölçülür |
   |---|---|
   | Anlaşmaya varma | Cevap verdiği sohbetlerden siparişe dönenler |
   | Sorunsuz teslim | Siparişlerde iade/itiraz açılmama |
   | Termine uyum | Gerçekleşen teslim günü ≤ söz verilen |
   | Yanıt hızı | Cevapsız bırakmama × ilk yanıt süresi medyanı |
   | Pazarlığa açıklık | Karşı teklif sonrası satıcının yazdığı fiyat düşmüş mü |
   | Çözüm üretme (yaratıcılık) | Stok/kapasite yetmeyince parti bölme, muadil, ortak üretim önerme ÷ tüm sıkışma anları |
   | Ürün çeşitliliği | Satış yaptığı farklı ürün ailesi sayısı |
   | Büyük sipariş deneyimi | Sorunsuz teslim ettiği en büyük siparişler |
   | Platform içi güven | WhatsApp, elden/faturasız ödeme önermeme |
   | Fiyat avantajı | Aynı üründe platform ortalamasına oran |

3. **Sıralama** (`karne/engine.ts`): ağırlıklı ortalama × kapasite uyumu (istenen adet, bu ailede teslim ettiği en büyük sipariş ve stokla karşılaştırılır; çözüm üreten satıcıya kısmi puan). **Üyelik paketi bu sıralamayı etkilemez.** Ana sıralama parametreleri ekranda açıklanır (P2B Tüzüğü 2019/1150 m.5).
4. **Risk uyarısı (B):** geçmişte platform dışına çekme, yüksek iade, gecikme, geç dönme, kanıtsız kapasite, az veri. Sohbet ekranında da alıcıya gösterilir (`GET /conversations/:id/karne`).
5. **Sonraki adım (C):** satıcıya düzenlenebilir ilk mesaj taslağı (ölçü teyidi, parti planı, platform içi ödeme) ve veriden çıkan ipuçları: "teyitli siparişlerde iade %3, teyitsizde %15", "karşı teklifte ortalama %6 indirim", ailedeki en sık iade nedeni.
6. **Kanıt paneli:** satıcının sonuç dağılımı, satış yaptığı aileler ve her sonuç türünden işin bağlandığı/koptuğu anın 3 mesajlık alıntısı (alıcı kimliği yok).

### Sentetik sohbet verisi

Gerçek pazarlık verisi henüz yok; yöntemi kanıtlamak için **1.600 sohbet** simüle edildi (`npm run synth -w @tedarikhub/api` → `apps/api/data/synthetic/`).

- **18 kurgusal satıcı**, her birinin gizli karakteri var (`synthetic/sellers.ts`: yanıt süresi, cevapsız bırakma, esneklik, yaratıcılık, iade eğilimi, ölçü titizliği, termin, kapasite, fiyat seviyesi, platform dışı eğilimi, hacim). Örnek: Kayseri'deki büyük üretici güvenilir ama pahalı; Ostim'deki hızlı ve ucuz ama özensiz; İkitelli'deki sorunlu (WhatsApp'a çeker, iadesi yüksek); Gebze'deki mükemmel ama yeni (az veri).
- **Sonuç önceden seçilmez:** her sohbet bir simülasyondur. Alıcı (8 alıcı tipi, 20 şehir, 5 yazım tarzı: samimi, resmi, kısa, ASCII, sesli yazma) kendi önceliğiyle yazar, satıcı karakterine göre davranır, sipariş/teslim/iade olasılıkla belirlenir. Teknik cevaplar ürünün gerçek katalog özelliklerinden kurulur.
- **Okumadan doğrulama** (`quality.json`, testte zorunlu):

  | Kontrol | Sonuç | Hedef (araştırma) |
  |---|---|---|
  | Anlaşma olmayan | %66 | %55–75 |
  | Tamamlanan | %32 | %22–42 |
  | İade / sipariş | %6,6 | %3–10 (mobilyada ~%10, hırdavatta ~%4) |
  | Sızıntı: tek kelimeyle sonucu tahmin | %69 (çoğunluk tahmini %66) | çoğunluğun en fazla 12 puan üstü |
  | Yakın kopya sohbet | %0 | < %5 |

  İnsan gözüyle kontrol için her sonuç türünden bir örnek: `ornekler.md` (12 sohbet, 5 dakikalık okuma).
- **Karne gizli karakteri geri buluyor mu?** Satıcı sıralamasında karakterle Spearman uyumu: çözüm üretme 0,93 · yanıt hızı 0,81 · fiyat 0,77 · termin 0,67 · güven 0,69 · sorunsuz 0,61 · esneklik 0,55.

### Değerlendirme (`GET /karne/degerlendirme`, ekranda da görünür)

104 test isteği (10 ürün ailesi × 7 öncelik profili × 500 / 10.000 adet). Doğru cevap gizli karakterden hesaplanır; motor bu karakteri görmez.

| | Akıllı eşleştirme | Klasik arama | Rastgele |
|---|---|---|---|
| İlk öneri gerçekten en uygun | **%82** | %51 | %22 |
| En uygun satıcı ilk 3'te | **%95** | %79 | %65 |
| Sıralama kalitesi (NDCG@3) | **0,99** | 0,85 | 0,69 |
| Kötü satıcıya yönlendirme (alt üçte bir) | **%0** | %1 | %25 |

Bu tablo bir **iç tutarlılık** testidir: gizli karakteri ve uygunluk formülünü de biz yazdığımız için motorla aynı ağırlıkları paylaşır ve sonucu iyimser gösterir. Bu yüzden aşağıdaki iki bağımsız kontrol eklendi.

### Bağımsız doğrulama (`GET /karne/dogrulama`, ekranda "Geleceği tahmin" ve "Duyarlılık")

**1. Zaman bölmeli tahmin testi.** Gizli karakter kullanılmaz. Her satıcının sohbetleri tarihe göre sıralanır; eski %70'inden (1.118 sohbet) karne kurulur, yeni %30'unda (482 sohbet) gerçekte ne olduğu tahmin edilir. Karşılaştırma tabanı: herkese platform ortalamasını söylemek.

| Olay | Vaka | Gerçekleşme | Ayırt etme (AUC) | Ortalamaya göre hata düşüşü (Brier becerisi) |
|---|---|---|---|---|
| Anlaşma olur mu | 448 | %36 | 0,58 | +%1 |
| İade/itiraz açılır mı | 159 | %9 | 0,71 | +%6 |
| Teslim gecikir mi | 159 | %14 | 0,63 | −%1 |
| Platform dışına çeker mi | 448 | %7 | 0,76 | +%12 |

Okuma: karne dört olayda da satıcıları yazı turadan (0,5) iyi ayırt ediyor; olasılık tahmini olarak üç olayda ortalamadan iyi. Gecikmede 159 teslim az: öncül 6 ile karne gürültüye fazla güveniyor, öncül 25 ile beceri +%3'e çıkıyor. Anlaşma olasılığı satıcıdan çok alıcıya ve fiyata bağlı, bu yüzden kazanç küçük.

**2. Duyarlılık analizi.** Elle seçilen sayılar değişirse sonuç bozuluyor mu?

- Öncül gücü 2 / 6 / 12 / 25: ilk öneri isabeti %81–84, NDCG@3 0,98–0,99; ilk önerilen satıcı %93–96 aynı.
- Alıcının gerçek öncelikleri bizim çıkardığımızdan ±%50 farklıysa (her ağırlık ×0,5–1,5, 20 tohumlu deneme): isabet ortalama %81, en kötü %74; klasik arama %56. 20/20 denemede eşleştirme klasik aramadan iyi.
- Motorun ağırlıkları ±%50 farklı seçilseydi ilk önerilen satıcı ortalama %92 aynı kalırdı (en kötü %84).

Sınır: sentetik satıcıların davranışı zamanla değişmiyor; gerçek pazarda tahmin skorları daha düşük çıkar. Sıradaki adımlar: (a) karakter→davranış kuralları bilerek farklı olan ikinci bir üreteçle "yanlış dünya" testi, (b) gerçek sohbet ve sipariş kayıtları geldikçe aynı zaman bölmeli testi gerçek veriyle tekrarlamak.

**Dürüstlük notu:** Veri sentetik ve karakter→davranış kurallarını biz yazdık; sonuç *yöntemin sohbetlerden satıcı davranışını geri çıkarabildiğini* gösterir, gerçek pazarda aynı başarıyı garanti etmez. Gerçek sohbetler geldikçe aynı ölçüm, sipariş/iade kayıtları doğru cevap kabul edilerek tekrarlanır. Şablon dil sınırlı (distinct-2 ≈ 0,08); kelime çeşitliliğini artırmak için sıradaki adım iskeleti modelle yeniden yazdırmak. Kaynaklar (oranların dayanağı): [Capterra B2B dönüşüm](https://www.capterra.com/resources/average-b2b-conversion-rate/), [Elogic teklif→sipariş](https://elogic.co/blog/quote-to-order-cycle-time-manufacturing-scorecard/), [Alibaba satıcı yanıt rehberi](https://seller.alibaba.com/kr/usage-guidelines/respond-to-inquiries-and-messages), [Alibaba yıldız puanı](https://seller.alibaba.com/kr/usage-guidelines/star-ratings-2026-july-update), [Ecosire Alibaba B2B](https://ecosire.com/blog/alibaba-b2b-selling), [Claimlane iade oranları](https://www.claimlane.com/resources/blog/average-ecommerce-return-rates), [Claimlane mobilya iadesi](https://www.claimlane.com/resources/blog/furniture-returns-management), [Eightx mobilya iadesi](https://eightx.co/blog/average-furniture-and-home-return-rate-benchmarks), [Firstchair mobilya iade istatistikleri](https://www.firstchair.app/blog/furniture-return-rate-statistics), [uShip mobilya hasarı](https://www.uship.com/blog/business-shipping/reducing-damage-claims-furniture-deliveries/), [Shopify B2B iadeler](https://www.shopify.com/uk/blog/b2b-returns), [Distribution Strategy](https://distributionstrategy.com/reducing-product-returns-treat-the-cause-not-the-symptom), [Shopify TR iadeler](https://www.shopify.com/tr/blog/e-ticaret-iadeleri), [ikas iade oranı](https://ikas.com/tr/blog/urun-iade-orani-nedir-nasil-azaltilir), [Ticaret Bakanlığı e-ticaret raporu](https://ticaret.gov.tr/duyurular/turkiyede-e-ticaretin-gorunumu-raporu-yayinlandi-12-05-2026), [Ekonomist](https://www.ekonomist.com.tr/haberler/e-ticaret-hacminde-istikrarli-ve-dengeli-buyume-beklentisi-70638).

## Sipariş risk skoru (fintek: dolandırıcılık ve risk analizi)

Alıcı sipariş vermeden önce sorar: **"Bu sipariş sorunlu biter mi, neden, ne yapmalıyım?"** Sorunlu = iade/itiraz açıldı ya da söz verilen günden geç teslim edildi. Modül: `apps/api/src/modules/risk`.

- **İki ayrı açıklanabilir model:** iade/itiraz ve gecikme için birer L2 düzenlemeli lojistik regresyon (bağımlılık yok, deterministik). Sorunlu sipariş olasılığı = 1 − (1 − P(iade)) × (1 − P(gecikme)). Her özelliğin katkısı tek sayı (ağırlık × standart değer), bu yüzden gerekçe kesin: "Bu sohbette satıcı WhatsApp'a çekmeye çalıştı", "Ölçü yazılı teyit edilmedi", "Satıcı sonucu belli N siparişin K tanesini söz verdiği günden geç teslim etmiş".
- **Özellikler yalnızca sipariş anında bilinenle hesaplanır:** sohbetin sipariş verilene kadarki kısmı (sonraki "kargo nerede", "iade açtım" mesajları kullanılmaz), satıcının o ana kadar sonucu belli olmuş siparişleri (teslim + 2 gün), o anki platform ortalamaları. Testler bunu ayrıca denetler: siparişin kendi sonucunu tersine çevirmek ya da gelecekte kayıt eklemek skoru değiştirmez.
- **Özellikler:** satıcının geçmiş iade, gecikme ve platform dışına çekme oranı (Beta öncüllü), sonucu belli sipariş sayısı; bu sohbette platform dışı ödeme teklifi, ölçünün yazılı teyidi, ölçü sorusunun geçiştirilmesi, pazarlıkta indirim; adetin satıcının bu ailede teslim ettiği en büyük siparişe oranı, söz verilen süre, fiyatın platform ortalamasına oranı.
- **Bantlar ve öneri:** olasılık platform tabanının 1,6 katı ve üstüyse "Yüksek", 1,2 katı ve üstüyse "Orta". Riski artıran etkene göre öneri: ödemeyi teslim onayına kadar emanette tutmak, ölçüyü yazılı teyit ettirmek, WhatsApp/elden ödemeye geçmemek, parti parti sevkiyat. Model karar vermez; üyelik paketi skoru etkilemez.

Uçlar (giriş gerekli): `POST /risk/siparis` (verilmemiş siparişi puanla), `GET /risk/sohbet/:id` (geçmiş sipariş: sipariş anında model ne derdi, sonra ne oldu), `GET /risk/model` (ağırlıklar), `GET /risk/dogrulama` (aşağıdaki test), `GET /conversations/:id/risk?adet=&fiyat=&termin=` (canlı sohbette alıcıya "şimdi sipariş versem?"; karne kutusu gibi iki tarafın yazışma analizi rızasına bağlı, satıcıya gösterilmez).

Ekranlar:

- **Satıcı eşleştir (`/eslestir`)**: her satıcı kartında "Sipariş riski" rozeti ve açılır kutusu. İstekteki adet ve satıcının fiyatıyla, sohbet başlamadan hesaplanır; adet ve termin değiştirilip yeniden hesaplanabilir. Yan sütunda doğrulama tablosu (model ve karne, yeni siparişlerde).
- **Sohbet (`/mesajlar/:id`, yalnızca alıcı)**: "Şimdi sipariş versem?" kutusu. Sohbetin şu ana kadarki mesajlarıyla puanlanır ve yeni mesaj geldikçe yenilenir; adet/fiyat yazılmadıysa ürünün en az sipariş miktarı ve ilk kademe fiyatı varsayılır ve bu söylenir.
- Gerekçe listesinde sohbet yokken sohbet sinyalleri "olmadı" diye yazılmaz (yalnızca ölçü teyidi eksikliği söylenir). "Satıcının sipariş sayısı" iade ve gecikme tahminlerinde ters yönde çalıştığı için gerekçe olarak gösterilmez; olasılığa yine katılır ve ağırlığı `/risk/model` ucunda açıktır.

### Zaman bölmeli doğrulama (`GET /risk/dogrulama`)

Siparişler sipariş anına göre sıralanır; eski %70 ile eğitilir, yeni %30 tahmin edilir. Karne de her test siparişi için o anda bilinen kayıtlarla yeniden kurulur, yani iki yöntem aynı bilgiyi görür. 8 farklı tohumla üretilmiş sentetik veri setinin ortalaması (parantezde en kötü):

| Olay | Ortalama | Karne | Model: yalnızca satıcı geçmişi | Model: satıcı geçmişi + sohbet |
|---|---|---|---|---|
| İade/itiraz açılır mı (AUC) | 0,50 | 0,71 (0,56) | 0,73 (0,62) | **0,79 (0,68)** |
| Teslim gecikir mi (AUC) | 0,50 | 0,63 (0,52) | 0,62 (0,51) | 0,62 (0,51) |
| Sorunlu sipariş (AUC) | 0,50 | 0,67 (0,61) | 0,67 (0,62) | 0,68 (0,59) |

En riskli %20'lik dilim iadelerin %55'ini yakalıyor (karne %51, rastgele %20). "Yüksek" bandına düşen siparişlerin sorunlu bitme oranı, tüm test siparişlerindeki oranın ortalama iki katı (tohuma göre 1,3–3,3 kat).

Okuma: kazanç iadede ve sohbetten geliyor; ölçünün yazılı teyit edilmemesi ve platform dışı ödeme teklifi iadeyi en güçlü öngören iki sinyal. Gecikmede model karneyle aynı düzeyde: sentetik veride gecikme yalnızca satıcının huyuna bağlı, sohbette ek bilgi yok (acil, parti bölme ve yanıt süresi denendi, gürültü eklediği için gecikme modelinden çıkarıldı).

**Dürüstlük notu:** Veri sentetik ve üreteç iade olasılığını ölçü teyidine bilerek bağlıyor; modelin bunu geri bulması yöntemin çalıştığını gösterir, gerçek pazarda aynı başarıyı garanti etmez. Özellik seçimi de bu 8 tohumdaki sonuçlara bakılarak yapıldı, bu yüzden sayılar iyimser. Sıradaki adımlar: gerçek sipariş/iade kayıtlarıyla yeniden eğitmek, belge–beyan tutarsızlığı (ConnectUs güven skoru) gibi sinyalleri eklemek, kalibrasyonu gerçek veride ölçmek.

## Vadeli alım

Alıcı sepette **"Bu sepeti vadeli alabilir miyim, ne kadar, kaç gün?"** sorusunun cevabını görür. Modül: `apps/api/src/modules/vade`, uç `POST /vade/teklif` (yalnızca alıcı), ekran: sepetteki "Vadeli alım" kartı.

Vadeli ödemeyi bir finansman ortağı (banka/faktoring) karşılar; satıcıya ödeme bugünkü akıştaki gibi teslim onayından sonra geçer. İki risk ayrı bakılır:

1. **Alıcı öder mi?** Gerçek geri ödeme verisi olmadığı için model değil, açık kurallar (`policy.ts`): kimliği doğrulanmış firmaya 25.000 TL başlangıç limiti, son 12 ayda tamamlanan sipariş hacminin yarısı eklenir (üst sınır 1.000.000 TL); her itiraz limiti %20, ödenmeden süresi dolan her ödeme %25 düşürür, 3 ödenmeyen ödemede vadeli alım kapanır. 60 gün için 3, 90 gün için 6 tamamlanmış sipariş gerekir. Vade farkı örnek aylık %3,5. Sayılar finansman ortağıyla ayarlanacak varsayımlardır.
2. **Sipariş sorunlu biter mi?** Sepetteki her satıcı siparişi risk skoruyla puanlanır (en büyük kalem; rıza varsa alıcının o satıcıyla son sohbeti). Yüksek riskli sipariş peşin ödenir, orta riskli sepette en fazla 30 gün açılır. Gerekçe: iade/itirazla biten siparişte alıcı vadesinde ödemeyi durdurur, finansman anlaşmazlığa döner. Kart riski düşürecek adımları da gösterir (ör. ölçüyü yazılı teyit ettirmek).

### Uçtan uca akış (`modules/vade/plans.ts`)

1. **Sipariş.** Alıcı sepette "Bu siparişi vadeli öde"yi ve vadeyi seçer, `POST /checkout` `vade: { days }` ile gider. Vadeye alınabilen tutar kullanılabilir limitle sınırlanır (limit eksi açık vadelerin anaparası) ve peşin olmayan satıcı siparişlerine tutarları oranında dağıtılır. Kalanı alıcı seçtiği yöntemle hemen öder; sepetin tamamı vadeye alındıysa ödenecek bir şey kalmaz. Taksitli kartla birleşmez. Ödeme gelince ortak vadeli kısmı emanete yatırır (`FinancingPartner.fund`), plan **Aktif** olur, vade günü o andan sayılır. Defterde emanet sipariş toplamı kadar dolar, satıcı hakedişi değişmez.
2. **Hatırlatma ve gecikme.** `runVadeCollections` sunucu açılınca ve her saat (ayrıca `jobs:auto-release` betiğinde) çalışır: vadeden 7 ve 1 gün önce, vade günü, gecikmenin 1., 7. ve 14. gününde hatırlatma yazar (her biri bir kez). Vade geçince plan **Vadesi geçti** olur, günlük %0,15 gecikme faizi işler ve alıcının vadeli alımı ödenene kadar kapanır. 30 günü geçen borç **Tahsilatta** olur; 12 ay vadeli alım açılmaz.
3. **Geri ödeme.** Alıcı "Vadeli alımlarım" sayfasında `POST /vade/planlar/:id/odeme` ile ortaktan güne özel IBAN ve tutar alır. Erken ödemede vade farkı geçen gün kadar alınır (en az 15 gün). Ortağın bildirimi `POST /webhooks/finansman` (`x-partner-signature`) tutarı doğrular, planı kapatır; yanlış tutar 409 ile reddedilir ve kayda geçer. Para ortağa gider, platform defterine girmez.
4. **Geçmiş limiti etkiler.** Zamanında ödenen her vade limiti %10 artırır (en fazla %50), geç ödenen %20 düşürür.
5. **İade.** Satıcı iptali ya da itirazla iade olursa tutar önce o siparişin vadeli kısmından düşülür ve ortağa döner (`VADE_PARTNER_REFUND`); kalanı alıcıya gider. Borç sıfırlanırsa plan kapanır.

Ekranlar: alıcıda **Firmam → Vadeli alımlarım** (`/hesabim/vadeler`), operasyonda **Vadeli alımlar** (`/yonetim/vade`, menüde vadesi geçenlerin sayısı), sipariş detayında vadeli tutar. Satıcı yalnızca siparişin ne kadarının kaç gün vadeli alındığını görür, alıcının ödeme durumunu görmez.

**Demo.** Alıcı hesabıyla sepette vadeli öde → ödeme simülasyonu. Operasyon hesabıyla `/yonetim/vade`'de "7 gün ileri", "vadeyi geçir", "31 gün ileri" düğmeleri planın tarihlerini geri kaydırıp takibi çalıştırır; "ödendi say" geri ödemeyi simüle eder. Alıcı sayfasında "Erken öde" ardından "Demo: ödeme geldi say" da aynısını yapar. Bu düğmeler yalnızca `ENABLE_DEV_ROUTES` açıkken görünür.

## Belge sahteciliği kontrolü

Belge AI kontrolü belgeyi firmanın kendi profiliyle karşılaştırır (unvan, süre, kapsam, kapasite). Sahtecilik kontrolü (`apps/api/src/modules/docs/fraud.ts`) belgenin kendisine ve platformdaki diğer belgelere bakar:

- **Aynı dosya başka firmada:** dosyanın SHA-256 özeti başka bir firmanın belgesinde de varsa.
- **Aynı belge numarası başka firmada:** aynı türde, numarası (boşluk ve tireler atılarak) aynı olan belge başka firmada kayıtlıysa.
- **Düzenleyen kuruluş:** bilinen belgelendirme kuruluşları listesinde değilse uyarı. Liste elle tutulur; TÜRKAK veya kuruluş sicillerine henüz bağlanmıyor.
- **Geçerlilik süresi:** belge türü için olağan süreden uzunsa uyarı (ör. ISO 9001 ve 14001 için 3 yıl).
- **Düzenleme izi:** yüklenen görselin meta verisinde Photoshop, GIMP, Canva gibi bir program izi varsa uyarı.

Aynı dosya ya da numara iki firmada varsa, sonradan yükleyen "sahtecilik şüphesi yüksek", önce yükleyen "incelenmeli" olur. Yüksek şüpheli belge güven skoruna ve doğrulanmış belgelere sayılmaz; alıcı yalnızca belgenin incelemede olduğunu görür. Satıcı diğer firmanın adını görmez. Operasyon ekibi şüpheli belgeleri ve hangi firmalarla çakıştığını Yönetim paneli → Belge sahteciliği sekmesinde (`GET /admin/doc-fraud`) görür.

Demo verisinde Ümraniye Kilit'in CE belgesi profiliyle tutarlı görünür, ama numarası Konya Bağlantı'nın CE belgesiyle aynıdır, kuruluşu tanınmaz, geçerliliği 7 yıldır ve dosyada Photoshop izi vardır (kurgusal kayıt). Gömülü demo veritabanı bu sürümle bir kez yeniden yüklenir.

## Operasyon paneli

Operasyon ekibi `ops@tedarikhub.test` ile girer ve doğrudan `/yonetim` paneline düşer. Bu hesap alıcı ekranlarını, yapay zekâ ajanını ve rıza kartını görmez; panelin dışındaki bir adrese giderse panele geri yönlenir. Soldaki menüde her ekranın yanında bekleyen iş sayısı durur (`GET /admin/ozet`). Bütün `/admin/*` uçları yalnızca platform hesabına açıktır.

- **Genel bakış:** bugün yapılacaklar (bekleyen satıcı, açık ihtilaf, şüpheli belge, kaçak uyarısı), risk merkezi ve denetim kaydından son işlemler (`GET /admin/islemler`).
- **Satıcı doğrulama:** solda başvuru listesi (IBAN, belge, ürün, şüpheli belge rozetleriyle), sağda satıcı dosyası (`GET /admin/sellers/:id/dosya`). Dosyada kontrol listesi var: VKN/TCKN doğrulama hanesi, IBAN mod-97 kontrolü, açık adres, profille tutarlı belge, belge sahteciliği, katalog, yetkili kişi ve üreticiler için kapasite raporu. Önerilen yöntem İstanbul'da saha ziyareti, diğer illerde görüntülü görüşme. IBAN'ı eksik ya da yüksek şüpheli belgesi olan satıcı onaylanamaz (`IBAN_REQUIRED`, `FRAUD_DOC`). Onay ve ret ikinci bir adımla yapılır; ret nedeni satıcıya gösterilir.
- **Siparişler:** bütün siparişler, durum süzgeci ve sayılarıyla (`GET /admin/orders?status=`).
- **İhtilaflar:** alıcının itirazı, kutu açılış videosu, kargo, ürünler ve bloke tutar bir arada. Karar öncesi "alıcıya ne iade edilir, satıcıya ne aktarılır" önizlemesi ve onay adımı var.
- **Belge sahteciliği:** işaretli belgeler, kural kural nedenleriyle; her belgeden satıcının dosyasına gidilir.
- **Kaçak uyarıları:** platform dışına çıkma işaretli mesajlar konuşma başına gruplanır; iki tarafın da denediği ya da üç ve daha fazla işaret olan konuşmalar üstte. Orijinal mesaj ve karşı tarafa giden maskelenmiş hali birlikte görünür.

### Risk merkezi

Genel bakışın ana bölümü. `GET /admin/risk-merkezi` yeni bir skor üretmez; ayrı çalışan sinyalleri tek sayfada toplar, her satırın nedeni kendi modülünden gelir:

- **Açık siparişler:** ödeme bekleyen, emanette, kargoda, teslim edilmiş ve itirazlı siparişler risk modelinden geçer. Her sipariş verildiği andaki bilgiyle puanlanır (satıcının o güne kadarki geçmişi, ürün ailesi, adet; iki firma da izin verdiyse sipariş öncesi yazışma). İtirazlı siparişler en üstte, sonra risk seviyesi.
- **Dikkat isteyen satıcılar:** geçmiş iade ve gecikme oranı (en az 10 sonuçlanmış sipariş ve platform ortalamasının 1,5 katı), şüpheli belge, platform dışına çekme mesajı, açık itiraz. Her sinyal ilgili ekrana bağlanır.
- **Alıcıların vadeli alım limiti:** vadeli alım teklifiyle aynı kurallar (`buyerLimit`); vade açılmayanlar ve limiti düşürülenler önce.
- **Model sağlığı:** zaman bölmeli doğrulamada "yüksek" bandın gerçekten daha sorunlu bitip bitmediği.

İlk açılışta risk modeli eğitildiği için birkaç saniye sürer, sonra 5 dakika önbellekte kalır.

## Operatör sinyali (SIM değişikliği ve hat sahibi)

Hesap ele geçirmenin en yaygın yolu SIM değiştirme: dolandırıcı kurbanın numarasını yeni bir SIM'e taşır, SMS kodlarıyla hesaba girer ve parayı kendi IBAN'ına çevirir. Platform, telekom operatörlerinin GSMA Open Gateway / CAMARA API'lerinden iki sinyal okur:

- **SIM değişikliği** (CAMARA SIM Swap, `retrieve-date`): hattın SIM'i en son ne zaman değişti. Son 72 saat **yüksek**, 30 güne kadar **dikkat**.
- **Hat sahibi eşleşmesi** (CAMARA KYC Match): satıcı başvurusundaki ad soyad, hattın kayıtlı sahibiyle eşleşiyor mu. Operatöre numara ve ad gider, yanıt yalnızca eşleşti/eşleşmedi ve benzerlik puanıdır; operatörün kayıtlı bilgisi platforma gelmez.

Kurallar (`apps/api/src/modules/operator/signals.ts`, `LINE_POLICY`):

- **IBAN değişikliği:** SIM'i 72 saat içinde değişmiş bir kullanıcı firmanın IBAN'ını değiştiremez (`409 SIM_SWAP_HOLD`); deneme `OPERATOR_HOLD` olarak kayda geçer ve operasyon panelinde görünür.
- **Vadeli alım:** aynı durumda vade kapanır, sipariş peşin ödenebilir. SIM'i 30 gün içinde değişmişse limit yarıya iner.
- **Satıcı doğrulama:** dosyada "Operatör hat kontrolü" satırı. Hat başka biri adına kayıtlıysa uyarı verir ama onayı engellemez (şirket hattı ya da bir yakınının hattı olabilir; görüşmede sorulur).
- **Sinyal yoksa karar yok:** numara kayıtlı değilse, operatör kapsam dışıysa ya da API yanıt vermezse hiçbir işlem engellenmez, limit değişmez.

Ekranlar: operasyon panelinde **Operatör sinyalleri** (`/yonetim/operator`), risk merkezinde "Telefon hattı uyarıları", sipariş kartlarında hat bandı, satıcı dosyasında kişi başına hat rozeti.

Adaptör: `apps/api/src/integrations/camara.ts`. `OPERATOR_API_BASE` (ve `OPERATOR_API_TOKEN`) tanımlıysa gerçek ağ geçidine gider; yoksa demo senaryolarıyla çalışan sahte operatör kullanılır (`modules/operator/demo-lines.ts`):

| Hesap | Senaryo |
|---|---|
| kaya-aksesuar | SIM 20 saat önce değişti: IBAN değişikliği ve vadeli alım kapalı |
| istanbul-kilit | SIM 9 gün önce değişti: dikkat |
| ozturk-atolye | Hat Hasan Öztürk adına kayıtlı: doğrulamada uyarı |
| demir-ahsap | SIM 200 gün önce değişti: temiz |

Geliştirme modunda operatör sayfasındaki "Demo: SIM değişti say" düğmesi herhangi bir hattı anında yüksek riske çeker (`POST /admin/operator/simule`, prod'da 404). Testler: `apps/api/src/operator.test.ts`.

## Operatör güven sinyali: kredi geçmişi olmayan KOBİ'ye limit

Bankada ya da platformda geçmişi olmayan küçük atölyenin elindeki en uzun süreli kayıt çoğu zaman telefon hattıdır. Alıcı açık rıza verirse (`operator_kredi`) operatöre GSMA Open Gateway (CAMARA) ile yalnızca evet/hayır soruları sorulur (`modules/operator/trust.ts`):

| Sinyal | CAMARA API | Soru |
|---|---|---|
| Numara doğrulaması | Number Verification | Bu işlemi yapan cihaz gerçekten bu numaraya mı bağlı? (gerçekte mobil veriyle, SMS kodu olmadan) |
| Hat süresi ve türü | KYC Tenure | Hat 3 / 1 yıldan uzun süredir aynı abonede mi? Kurumsal, faturalı, ön ödemeli? |
| Hat sahibi | KYC Match | Hattın sahibi, firmada yetkili olarak kayıtlı kişi mi? |

**Karar (açık kurallar, başlangıç değerleri):** numara doğrulanmış + hat sahibi eşleşiyor + 3+ yıllık faturalı ya da kurumsal hat → **güçlü**, başlangıç limiti ×2 (25.000 → 50.000 TL). Numara doğrulanmış + sahibi çelişmiyor + 1+ yıllık hat → **orta**, ×1,4. Numara doğrulanmadan hiçbir artış yok. Artış yalnızca başlangıç limitine ve yalnızca platformda 3'ten az tamamlanmış siparişi olan alıcıya uygulanır; geçmiş oluştukça limit sipariş ve ödeme geçmişinden gelir. Çarpanlar finansman ortağının gerçek geri ödeme verisiyle ayarlanmalıdır; bu bir kredi modeli değil, kimlik ve süreklilik sinyalidir.

- Rıza yoksa operatöre bu sorular hiç sorulmaz (testli). Rıza sepetteki vadeli alım kartında, ne için olduğu yazılarak alınır; Gizlilik ve izinler'den geri alınınca limit hemen eski haline döner. Açık Rıza ve Aydınlatma metinlerine eklendi.
- Numara doğrulaması 90 gün geçerli, sonucu denetim kaydında maskeli numarayla (`LINE_NUMBER_VERIFIED`). Başka cihazdan yapılan başarısız doğrulama artışı kaldırır.
- Uçlar: `GET /vade/operator`, `POST /vade/operator/dogrula` (alıcı). Teklifte `operator` alanı ve limit gerekçesi.

**Arama yönlendirme (Call Forwarding Signal, güvenlik, rızadan bağımsız):** hatta koşulsuz yönlendirme açıksa IBAN değişikliği (`CALL_FORWARDING_HOLD`) ve vadeli alım durur; doğrulama araması dolandırıcıya gidemez. SIM değişikliğinin aksine süre beklenmez, kullanıcı yönlendirmeyi kapatınca işlem hemen açılır. Operatör sinyalleri sayfasında "Demo: arama yönlendir" düğmesi.

Adaptör yolları CAMARA belgelerindeki biçimde ve yapılandırılabilir (`integrations/camara.ts`). Number Verification gerçekte kullanıcının cihazından başlayan ağ tabanlı yetkilendirme ister; ön yüz akışı ağ geçidine göre eklenir. Demo: jüri demosunda **Usta Nalbur** (platformda siparişi yok, 9 yıllık faturalı hat). Testler: `apps/api/src/operator-trust.test.ts`.

## Turkcell ekosistemi: Paycell, Financell, BiP

Ödeme, vadeli alımın finansmanı ve bildirim üç adaptörün arkasında (`PspAdapter`, `FinancingPartner`, `Notifier`). Hangilerinin kullanılacağı ayrı bir kod dalıyla değil, ortam değişkeniyle seçilir:

| `ENTEGRASYON_PROFILI` | Ödeme ve emanet | Vadeli alımın finansmanı | Bildirim |
|---|---|---|---|
| `turkcell` (varsayılan) | Paycell | Financell | BiP |
| `genel` | adsız ödeme kuruluşu | adsız finansman ortağı | yalnızca kayıt |

- **Üçü de simülasyon.** Davranışları sahte adaptörlerle aynı; kimlikleri, referans biçimleri (`PCL-…`, `FNC-…`, `BIP-…`) ve arayüzdeki adları bu kurumlara göre. Gerçek bağlantı her kurumla sözleşme ve kurumun API belgeleriyle `apps/api/src/integrations/turkcell.ts` içindeki sınıfları değiştirmekle olur; geri kalan kod değişmez. Arayüzde "(simülasyon)" yazar.
- **Marka:** arayüzde yalnızca ad yazılır (`lib/partners.tsx` → "ödeme kuruluşu (Paycell)"), logo kullanılmaz.
- **Bildirimler** (`modules/notify`): ödeme emanete alınınca satıcıya, vadeli alım başlayınca ve takvimdeki her hatırlatmada (7 ve 1 gün kala, vade günü, gecikme, tahsilat) alıcıya. Firmanın telefonu kayıtlı ilk kullanıcısına (önce sahibi) gider; gönderilemezse akış durmaz. Sonuç denetim kaydına maskeli numarayla yazılır, operasyon panelinde **Bildirimler** sayfasında (`GET /admin/bildirimler`) görünür.
- **Webhook imzası:** `x-psp-signature` ve `x-partner-signature` başlıkları ham gövdenin HMAC-SHA256'sıdır (`sha256=<hex>`, `integrations/signing.ts`); ayrıştırılıp yeniden yazılmış JSON'a değil, ağdan gelen metne bakılır. Anahtarlar `PSP_WEBHOOK_SECRET`, `FINANSMAN_WEBHOOK_SECRET`; geliştirmede verilmezse sabit geliştirme anahtarı, prod'da ikisi de zorunlu.
- `GET /entegrasyonlar` arayüz metinleri için adları döner (gizli bilgi yok). Testler: `apps/api/src/turkcell.test.ts`.

## Jüri demosu ve etki ölçümü

Yerelde `http://localhost:3000/demo` açılır (yalnızca API geliştirme modunda, `ENABLE_DEV_ROUTES`):

1. **Demo verisini hazırla** düğmesi gerçek API akışıyla, geçmiş tarihli üç vadeli alım kurar: zamanında erken ödenmiş, vadesine 5 gün kalmış ve 11 gün gecikmiş (yeni demo alıcısı Kafe Bahar). Hatırlatma geçmişi takip işinin tarih sırasıyla çalıştırılmasıyla oluşur. Ayrıca Kerem ile satıcı arasında, satıcının ödemeyi platform dışına çekmeye çalıştığı örnek bir sohbet açar. Bir kez çalışır (`DEMO_SCENARIO_PREPARED` denetim kaydı).
2. On iki adımlık senaryo: her adım ilgili kurgusal demo hesabına şifresiz geçer ve doğru ekranı açar (sepet, vadeler, kredi geçmişi olmayan alıcının operatör sinyaliyle limit alması, sohbet, gecikmiş borç, IBAN değişikliğinin SIM sinyaliyle durması, risk merkezi, sahte belge, operatör sinyalleri, vade portföyü, telefon bildirimleri, etki ölçümü). Her adımda gösterilecek şey ve jüriye söylenecek tek cümle yazılıdır.

Uç noktalar: `GET /dev/demo`, `POST /dev/demo/hazirla`, `POST /dev/demo/giris` (yalnızca sabit demo hesap anahtarları). Üçü de prod'da kayıtlı değildir.

**Etki ölçümü** (`GET /admin/etki`, `/yonetim/etki`, prod'da da açık): güvenli ödeme, risk modeli, belge sahteciliği, operatör sinyali, vadeli alım ve kaçak uyarıları için sayılar kendi kayıtlarından çekilir. Risk modeli sayıları sentetik veride zaman bölmeli doğrulamadandır ve öyle etiketlenir. Tahmini kazanç gösterilmez; gerçek etkinin pilotta nasıl ölçüleceği listelenir.

## KVKK ve izinler

Kullanıcı yazışmaları ve yapay zekâya gönderilen metinler kişisel veri içerir. Bu yüzden:

- **Metinler:** `/yasal` altında Aydınlatma, Açık Rıza, Üyelik ve Kullanım Koşulları, Çerez, Ticari İleti (içerik `apps/web/src/lib/legal-docs.ts`; onay türleri ve veri sorumlusu bilgileri `packages/shared/src/legal.ts`). Her sayfanın altında bağlantılar var.
- **Kayıt:** Aydınlatma metni okundu ve üyelik koşulları zorunlu. Açık rızalar (yapay zekâ ile işleme ve yurt dışına aktarım, ticari yazışmaların analizi, ticari ileti) ayrı, isteğe bağlı ve **varsayılan kapalı**; vermeyen de üye olur.
- **Kayıt tutma:** `consents` tablosuna yalnızca ekleme yapılır (tür, verildi/geri alındı, metin sürümü, kanal, IP, zaman). Güncel durum, her tür için son kayıttır.
- **Gizlilik ve izinler** (`/izinlerim`): isteğe bağlı izinler tek dokunuşla açılıp kapanır; değişiklik geçmişi görünür.
- **Yapay zekâ kapısı:** model adaptörü her çağrıdan önce isteği yapanın rızasına bakar; yoksa ağa hiç çıkmadan `403 AI_CONSENT_REQUIRED` döner. Ajan ekranı bunu tek tıklık rıza kartıyla karşılar ve isteği tekrarlar. Kurallı yedeği olan özellikler (satıcı eşleştirme, kaçak mesaj tespiti) rızasız da yapay zekâsız çalışır. Satıcının "AI cevap öner" özelliği karşı tarafın da yapay zekâ rızasını ister.
- **Sohbet analizi:** sohbet ekranındaki risk/öneri kutusu iki tarafın da rızasını ister; satıcı karnesi yalnızca rıza vermiş satıcıların gerçek yazışmalarını kullanır (sentetik demo verisi hariç).
- **Çerez:** yalnızca zorunlu tarayıcı depolaması (oturum, sepet) kullanılıyor; onay değil bilgilendirme gösterilir.

Yayından önce: köşeli parantezli şirket bilgileri doldurulmalı, metinler hukuk danışmanına onaylatılmalı, saklama sürelerini uygulayan silme işi ve İYS kaydı eklenmeli.

## Güvenlik

OWASP API Security Top 10, ASVS ve PCI DSS kapsamına göre gözden geçirildi. Kart bilgisi sunucuya hiç gelmez (ödeme sayfası PSP'de). Fiyat ve yetki kararları sunucuda; tüm uçlar firma bazında yetkili. İstek sınırı (giriş, kayıt, teslim PIN'i, yapay zekâ), güvenlik başlıkları, sabit belirteç algoritması, prod'da kapalı geliştirme uçları. Bulgular, düzeltmeler ve açık kalanlar: [docs/GUVENLIK.md](docs/GUVENLIK.md); testler `apps/api/src/security.test.ts`.

## Canlıya çıkmadan önce yapılacaklar

- [ ] **PSP seçimi ve gerçek adaptör** (`PspAdapter`): alt üye işyeri, sanal IBAN, kısmi iade, webhook imzası. PSP çağrıları şu an DB transaction'ı içinde: gerçek entegrasyonda idempotency key + outbox deseni gerekir
- [ ] **Kargo API adaptörleri** (`CarrierAdapter`) + `syncCarrierDeliveries` ve `autoReleaseDue` için cron (`npm run jobs:auto-release -w @tedarikhub/api`; bu betik de şu an mock adaptörle kurulu)
- [ ] **GİB mükellef sorgusu** (`TaxpayerVerifier`) ve e-Fatura entegratör bağlantısı (Paraşüt / BizimHesap / QNB eFinans)
- [ ] **Dosya yükleme**: ürün fotoğrafı, ambar fişi, açılış videosu (nesne depolama + imzalı URL)
- [ ] Mali müşavir onayı: stopaj matrahı ve oranı, komisyon matrahı (`FeeConfig`, `packages/shared/src/settlement.ts`)
- [ ] Hukuk: KVKK metinleri hazır (taslak), şirket bilgileri + avukat onayı; satıcı sözleşmesi, ETBİS kaydı, VERBİS kaydı, İYS kaydı
- [ ] Saklama sürelerini uygulayan silme/anonimleştirme işi; ileride gerçek yazışmalar gece işiyle analiz edilecekse iki tarafın rızası kontrol edilmeli
- [ ] Operasyon paneli (web arayüzü). Admin uçları hazır: satıcı onayı, itiraz kararı, kaçak sinyalleri
- [ ] Arama: katalog büyüyünce aynı analiz zinciriyle Meilisearch/Typesense/OpenSearch'e taşıma (şu an bellek içi BM25, ~2000 ürüne kadar)
- [ ] Üyelik: PSP abonelik API'si, otomatik yenileme ve fatura
- [ ] Katalog aktarma: büyük kataloglar için arka plan işi ve ilerleme, ürün görsellerinin kendi depomuza kopyalanması, taranmış PDF'de sayfa → görsel dönüşümü
- [ ] Vadeli alım: finansman ortağı (Financell) anlaşması ve gerçek adaptör (`FinancingPartner`: fonlama, güne özel IBAN, iade mahsubu), oranların ortakla netleştirilmesi, ortak ile mutabakat raporu
- [ ] Paycell pazaryeri sözleşmesi ve gerçek `PspAdapter`; BiP kurumsal mesaj hesabı ve gerçek `Notifier` (şu an üçü de simülasyon)
- [ ] Operatör sinyali: Turkcell / Open Gateway ağ geçidi hesabı ve kapsam (`OPERATOR_API_BASE`), KVKK aydınlatma metnine operatör sorgusunun eklenmesi
- [ ] Refresh token, şifre sıfırlama, e-posta/SMS doğrulama, stok ayırma, ödeme isteğinde tekrar anahtarı (ayrıntı: [docs/GUVENLIK.md](docs/GUVENLIK.md))

## Lisans

[MIT](LICENSE)

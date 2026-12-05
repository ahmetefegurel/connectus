# Al Götür — Yerli 1688

Türkiye için AI merkezli B2B toptan tedarik pazaryeri: üretici ve toptancıyı butik, kafe, manav, market ve e-ticaret satıcısıyla buluşturur. Demo kataloğu 22 sektör, 58 kategoride yaklaşık 490 ürün ve 48 doğrulanmış satıcıdan oluşur: tekstil, gıda, hal, ev ve mobilya, yatak, halı, kumaş ve tuhafiye, bebek, temizlik, kozmetik, elektronik, küçük ev aletleri, elektrik, yapı ve boya, kafe-restoran ekipmanı, ofis, pet, oto, bahçe ve tarım, spor ve kamp, takı ve aksesuar, iş kıyafeti, oyuncak ve hediyelik. Fotoğraflar Wikimedia Commons'tan özgür lisanslı ([docs/FOTOGRAF_KAYNAKLARI.md](docs/FOTOGRAF_KAYNAKLARI.md)). Ürün kararlarının tamamı [docs/KARARLAR.md](docs/KARARLAR.md) dosyasında.

Hackathon case: **A3 — Economy & Productivity.** Küçük butik ve e-ticaret satıcısının tedarik işi bugün WhatsApp, telefon ve Merter'de dükkan dükkan gezmekle yürüyor. Al Götür'de:

- **Alıcı** ihtiyacını tek cümleyle yazar ("120 adet yazlık viskon elbise, adet 300 TL altı, üretici olsun"). **Tedarik ajanı** kataloğu arar, minimum ve kademe fiyatını fiyat motoruyla hesaplar ve sepet önerir.
- **Satıcı** ürünün fotoğrafını çeker. **Vision modeli** ilanı (başlık, kategori, kumaş/kalıp/yaka, renk, seri dağılımı) doldurur, fiyat aralığını katalog verisi önerir.
- **Mesajlarda** model satıcıya katalog bilgisine dayalı cevap taslağı yazar ve "akşam dükkana gel, elden hallederiz" gibi regex'in yakalayamayacağı platform dışı girişimleri işaretler.
- Ödeme lisanslı PSP üzerinden güvencede (escrow) tutulur, alıcı teslim aldığını onaylayınca satıcıya geçer.

## Yapı

```
packages/shared      İş kuralları (saf TS, testli): VKN/TCKN, seri/koli kademeli fiyat, KDV,
                     hakediş (komisyon/stopaj), sipariş durum makinesi, bloke süresi, mesaj maskeleme, kargo listesi
apps/api             Fastify modüler monolit + Drizzle ORM + PostgreSQL
  src/modules/       identity · catalog · trade (checkout, sipariş, itiraz, hakediş, defter) · messaging · admin · ai
  src/modules/ai/    llm.ts (OpenAI uyumlu sağlayıcı adaptörü) · search.ts (hibrit retrieval) · features.ts (3 AI özelliği)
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

Hızlı giriş: `admin` / `admin` → demo alıcı, `satici` / `satici` → demo satıcı. Yalnızca geliştirme modunda (`ENABLE_DEV_ROUTES`) açıktır, prod'da reddedilir.

Şifre: `Demo12345!` (bkz. `apps/api/src/seed-data.ts`)

| Rol | E-posta |
|---|---|
| Alıcı (butik, şahıs şirketi) | butik@tedarikhub.test |
| Satıcı, üretici rozetli, 14 tamamlanmış sipariş | merter-uretim@tedarikhub.test |
| Satıcı, toptancı, yeni (7 gün bloke) | osmanbey-toptan@tedarikhub.test |
| Satıcı, doğrulama bekliyor | gungoren-triko@tedarikhub.test |
| Operasyon (admin API) | ops@tedarikhub.test |

### Geliştirme simülasyonları

`ENABLE_DEV_ROUTES` (prod dışında varsayılan açık):
- `POST /dev/psp/complete/:checkoutId`: 3D Secure onayı veya havalenin havuza düşmesi
- `POST /dev/carrier/deliver/:orderId`: kargo API'sinden "teslim edildi" bilgisi
- `POST /dev/jobs/auto-release`: kabul penceresi dolan siparişleri otomatik onayla

## Mimari

```
            ┌────────────── apps/web (Next.js) ──────────────┐     apps/seller-mobile (Expo)
            │ Katalog · Tedarik Ajanı · Sepet · Sipariş       │            │
            │ Satıcı: Ürün Stüdyosu · Mesajlar + AI taslak    │            │
            └───────────────────────┬────────────────────────┘            │
                                    │ REST + JWT                           │
┌───────────────────────────────────▼──────────────────────────────────────▼──┐
│ apps/api (Fastify modüler monolit)                                          │
│  identity · catalog · trade · messaging · admin · ai                        │
│      │                    │                         │                       │
│      │       packages/shared (fiyat motoru, KDV, hakediş, durum makinesi)   │
│      │                    ▲   AI araçları fiyatı buradan alır               │
│  ai/llm.ts ──────► OpenAI uyumlu uç (Muse Glimmer) : chat · vision · embed  │
│  ai/search.ts ───► product_embeddings + anahtar kelime (hibrit retrieval)   │
│  integrations/ ──► PSP (alt üye işyeri escrow) · kargo · GİB mükellef       │
└───────────────────────────────┬─────────────────────────────────────────────┘
                                ▼
                 PostgreSQL (dev: gömülü PGlite) · ai_runs denetim kaydı
```

İlke: **model karar vermez, araç çağırır.** Fiyat, KDV, minimum sipariş ve stok kontrolü deterministik fiyat motorunda (`packages/shared/src/pricing.ts`) yapılır. Model yalnızca bu araçları seçer ve sonuçları açıklar. Ajanın önerdiği sepet tutarı, ödemede tahsil edilen tutarla aynı koddan gelir.

## Model Usage

| | |
|---|---|
| Birincil model | **Meta Muse Glimmer**, OpenAI uyumlu `/chat/completions` ucu üzerinden (`AI_BASE_URL`, `AI_MODEL`) |
| Görsel model | `AI_VISION_MODEL` (boşsa `AI_MODEL`). Görsel girişi `image_url` content part olarak gönderilir |
| Embedding | `AI_EMBED_MODEL` (isteğe bağlı), `/embeddings` ucu. Yoksa retrieval anahtar kelimeyle çalışır |
| Sağlayıcı bağımsızlığı | `apps/api/src/modules/ai/llm.ts` tek adaptör. OpenAI uyumlu herhangi bir uç (Muse Glimmer, Llama sunucusu, vLLM, Together vb.) env değişkeniyle takılır |

| Özellik | Teknik | Nerede |
|---|---|---|
| **Tedarik ajanı** (alıcı) | **Tool calling**: `search_products`, `get_product`, `quote`, `propose_cart`; en fazla 8 adımlık döngü. Model fiyat uyduramaz: `quote` motoru MOQ/kademe hatası döndürür, model düzeltip tekrar dener | `features.ts › runSourcingAgent`, `POST /ai/agent`, web `/ajan` |
| **Retrieval** | Hibrit arama: 0.7 × embedding kosinüs + 0.3 × anahtar kelime (Türkçe ek ayıklama: "elbiseler" → "elbise"); bütçe, üretici rozeti, kategori, renk filtreleri | `search.ts › hybridSearch` |
| **Fotoğraftan ilan** (satıcı) | **Vision + structured output**: JSON Schema ile `response_format` (`json_schema`, desteklenmezse `json_object`), Zod doğrulama, şemaya uymazsa tek onarım turu. Fiyat önerisi modelden değil, benzer ilanların retrieval sonucundan gelir | `features.ts › draftListingFromImage`, `POST /ai/listing-draft`, web `/satici/urun-ekle` |
| **Mesaj cevap taslağı** (satıcı) | Structured output (`reply`, `intent`, `facts_used`); sistem mesajına sohbetteki ürünün kademe ve stok bilgisi katalogdan eklenir (grounding) | `features.ts › suggestReply`, `POST /ai/conversations/:id/suggest-reply` |
| **Katalog okuma** (satıcı) | **Vision + structured output** (`catalog_extract` şeması): fiyat listesi/katalog fotoğrafı doğrudan görsel modele gider; PDF ve web sayfası metni parçalara bölünüp paralel yapılandırılır. Arama motorunun emin olamadığı ürünler tek bir çağrıyla modele sınıflandırılır (`catalog_categorize`). Model yoksa/test modunda Tesseract OCR + kurallı ayrıştırıcı | `catalog-import/service.ts`, `POST /seller/catalog-import/*`, web `/satici/katalog-aktar` |
| **Akıllı satıcı eşleştirme** (alıcı) | Structured output (`match_intent`): serbest metinden ürün ailesi, adet, kalite ve **öncelik etiketleri** çıkar. Model yalnızca etiketi seçer; etiketten sıralama ağırlığına geçiş kodda sabit ve açıklanabilir. Model yoksa/test modunda kurallı ayrıştırıcı | `match/intent.ts`, `POST /match`, web `/eslestir` |
| **Örtük kaçak tespiti** | Regex somut bilgi (IBAN, telefon, e-posta) bulamazsa model niyeti sınıflandırır (structured output, 4 sn zaman aşımı, hata durumunda mesaj yine iletilir). Güven ≥ 0.7 ise kullanıcı uyarılır, mesaj engellenmez | `features.ts › classifyLeakage`, `messaging/routes.ts` |

Her model çağrısı `ai_runs` tablosuna (özellik, model, süre, başarı, araç sayısı) yazılır. Testler (`apps/api/src/ai.test.ts`) gerçek bir tool-calling modelin adımlarını taklit eden senaryolu sahte modelle ajan döngüsünü, onarım turunu, yetki ve 503 yollarını doğrular.

AI'ı açmak için `.env` içine:

```bash
AI_BASE_URL=https://<muse-glimmer-ucu>/v1
AI_API_KEY=<anahtar>
AI_MODEL=<model-adı>
```

AI yapılandırılmamışsa pazaryerinin geri kalanı çalışır, AI ekranları açıklayıcı bir mesaj gösterir.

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
2. **Kök bulma:** hafif Türkçe ek budayıcı (`elbiseler` → `elbise`, `domatesi` → `domates`).
3. **Kavram sözlüğü:** `kıyafet`, `giyim`, `konfeksiyon` → Tekstil sektörü; `manav` → Meyve & Sebze; `tişört` ↔ `t-shirt`; `kot` ↔ `jean` gibi eş anlamlılar ve üst kavramlar.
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

## Akıllı satıcı eşleştirme (mobilya hırdavatı)

Alıcı ne istediğini kendi diliyle yazar: *"10000 tane A kalite mobilya tekeri istiyorum, başım ağrımasın, satıcıyla anlaşabileyim"*. Sistem geçmiş pazarlık sohbetlerinden her satıcı için gizli bir karne çıkarır ve isteğe göre sıralar (`/eslestir`).

1. **İstek ayrıştırma:** ürün ailesi (teker, ayak, menteşe, ray, amortisör, kulp, vida, sünger, kumaş, levha), adet ("10 bin", "10.000", "on bin"), kalite ve öncelikler. "Başım ağrımasın" → sorunsuz teslim + termin + platform içi güven; "anlaşabileyim" → pazarlığa açıklık + anlaşmaya varma; "ucuz" → fiyat; "acil" → hız + termin; "muadil de olur" → çözüm üretme; "tek yerden" → çeşitlilik. 5.000 adet üstünde büyük sipariş deneyimi ağırlaşır.
2. **Satıcı karnesi** (`match/score.ts`): yalnızca platformun gerçekten bildiği şeylerden hesaplanır: mesaj metni, zaman damgası, sipariş/teslim/iade kaydı, katalog. Her metrik Beta öncülüyle yumuşatılır; az verili satıcı ortalamaya çekilir ve **"Yeni satıcı"** rozeti alır.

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

3. **Sıralama** (`match/engine.ts`): ağırlıklı ortalama × kapasite uyumu (istenen adet, bu ailede teslim ettiği en büyük sipariş ve stokla karşılaştırılır; çözüm üreten satıcıya kısmi puan). **Üyelik paketi bu sıralamayı etkilemez.** Ana sıralama parametreleri ekranda açıklanır (P2B Tüzüğü 2019/1150 m.5).
4. **Risk uyarısı (B):** geçmişte platform dışına çekme, yüksek iade, gecikme, geç dönme, kanıtsız kapasite, az veri. Sohbet ekranında da alıcıya gösterilir (`GET /conversations/:id/insights`).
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

### Değerlendirme (`GET /match/evaluation`, ekranda da görünür)

104 test isteği (10 ürün ailesi × 7 öncelik profili × 500 / 10.000 adet). Doğru cevap gizli karakterden hesaplanır; motor bu karakteri görmez.

| | Akıllı eşleştirme | Klasik arama | Rastgele |
|---|---|---|---|
| İlk öneri gerçekten en uygun | **%83** | %49 | %22 |
| En uygun satıcı ilk 3'te | **%95** | %77 | %65 |
| Sıralama kalitesi (NDCG@3) | **0,99** | 0,84 | 0,69 |
| Kötü satıcıya yönlendirme (alt üçte bir) | **%0** | %9 | %25 |

**Dürüstlük notu:** Veri sentetik ve karakter→davranış kurallarını biz yazdık; sonuç *yöntemin sohbetlerden satıcı davranışını geri çıkarabildiğini* gösterir, gerçek pazarda aynı başarıyı garanti etmez. Gerçek sohbetler geldikçe aynı ölçüm, sipariş/iade kayıtları doğru cevap kabul edilerek tekrarlanır. Şablon dil sınırlı (distinct-2 ≈ 0,08); kelime çeşitliliğini artırmak için sıradaki adım iskeleti modelle yeniden yazdırmak. Kaynaklar (oranların dayanağı): [Capterra B2B dönüşüm](https://www.capterra.com/resources/average-b2b-conversion-rate/), [Elogic teklif→sipariş](https://elogic.co/blog/quote-to-order-cycle-time-manufacturing-scorecard/), [Alibaba satıcı yanıt rehberi](https://seller.alibaba.com/kr/usage-guidelines/respond-to-inquiries-and-messages), [Alibaba yıldız puanı](https://seller.alibaba.com/kr/usage-guidelines/star-ratings-2026-july-update), [Ecosire Alibaba B2B](https://ecosire.com/blog/alibaba-b2b-selling), [Claimlane iade oranları](https://www.claimlane.com/resources/blog/average-ecommerce-return-rates), [Claimlane mobilya iadesi](https://www.claimlane.com/resources/blog/furniture-returns-management), [Eightx mobilya iadesi](https://eightx.co/blog/average-furniture-and-home-return-rate-benchmarks), [Firstchair mobilya iade istatistikleri](https://www.firstchair.app/blog/furniture-return-rate-statistics), [uShip mobilya hasarı](https://www.uship.com/blog/business-shipping/reducing-damage-claims-furniture-deliveries/), [Shopify B2B iadeler](https://www.shopify.com/uk/blog/b2b-returns), [Distribution Strategy](https://distributionstrategy.com/reducing-product-returns-treat-the-cause-not-the-symptom), [Shopify TR iadeler](https://www.shopify.com/tr/blog/e-ticaret-iadeleri), [ikas iade oranı](https://ikas.com/tr/blog/urun-iade-orani-nedir-nasil-azaltilir), [Ticaret Bakanlığı e-ticaret raporu](https://ticaret.gov.tr/duyurular/turkiyede-e-ticaretin-gorunumu-raporu-yayinlandi-12-05-2026), [Ekonomist](https://www.ekonomist.com.tr/haberler/e-ticaret-hacminde-istikrarli-ve-dengeli-buyume-beklentisi-70638).

## Canlıya çıkmadan önce yapılacaklar

- [ ] **PSP seçimi ve gerçek adaptör** (`PspAdapter`): alt üye işyeri, sanal IBAN, kısmi iade, webhook imzası. PSP çağrıları şu an DB transaction'ı içinde: gerçek entegrasyonda idempotency key + outbox deseni gerekir
- [ ] **Kargo API adaptörleri** (`CarrierAdapter`) + `syncCarrierDeliveries` ve `autoReleaseDue` için cron (`npm run jobs:auto-release -w @tedarikhub/api`; bu betik de şu an mock adaptörle kurulu)
- [ ] **GİB mükellef sorgusu** (`TaxpayerVerifier`) ve e-Fatura entegratör bağlantısı (Paraşüt / BizimHesap / QNB eFinans)
- [ ] **Dosya yükleme**: ürün fotoğrafı, ambar fişi, açılış videosu (nesne depolama + imzalı URL)
- [ ] Mali müşavir onayı: stopaj matrahı ve oranı, komisyon matrahı (`FeeConfig`, `packages/shared/src/settlement.ts`)
- [ ] Hukuk: KVKK aydınlatma metni, üyelik ve satıcı sözleşmeleri, ETBİS kaydı
- [ ] Operasyon paneli (web arayüzü). Admin uçları hazır: satıcı onayı, itiraz kararı, kaçak sinyalleri
- [ ] Arama: katalog büyüyünce aynı analiz zinciriyle Meilisearch/Typesense/OpenSearch'e taşıma (şu an bellek içi BM25, ~2000 ürüne kadar)
- [ ] Üyelik: PSP abonelik API'si, otomatik yenileme ve fatura
- [ ] Katalog aktarma: büyük kataloglar için arka plan işi ve ilerleme, ürün görsellerinin kendi depomuza kopyalanması, taranmış PDF'de sayfa → görsel dönüşümü
- [ ] Rate limiting, refresh token, şifre sıfırlama, e-posta/SMS doğrulama

## Lisans

[MIT](LICENSE)

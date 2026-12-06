<p align="center">
  <img src="docs/img/banner.svg" alt="Al Götür: mobilya ve hırdavat için AI destekli B2B tedarik" width="100%">
</p>

<p align="center">
  <a href="https://github.com/ahmetefegurel/connectus/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/ahmetefegurel/connectus/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="Case A3" src="https://img.shields.io/badge/case-A3%20Economy%20%26%20Productivity-a45630">
  <img alt="Muse Glimmer" src="https://img.shields.io/badge/model-Meta%20Muse%20Glimmer-0467DF?logo=meta&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white">
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white">
  <img alt="Fastify" src="https://img.shields.io/badge/Fastify-API-202020?logo=fastify&logoColor=white">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/lisans-MIT-5d2e1c"></a>
</p>

<p align="center">
  <a href="#problem">Problem</a> ·
  <a href="#demo-akışı">Demo akışı</a> ·
  <a href="#model-usage">Model Usage</a> ·
  <a href="#mimari">Mimari</a> ·
  <a href="#çalıştırma">Çalıştırma</a> ·
  <a href="#ekip">Ekip</a>
</p>

---

**Al Götür**, mobilya ve hırdavat sektörü için yapay zekâ destekli bir B2B toptan pazar yeri. Alıcı ihtiyacını tek cümleyle yazar. Muse Glimmer talebi yapılandırır ve GTİP/HS kodunu seçer. Eşleştirme motoru üreticileri kapasite, belge ve termine göre sıralar, elenenlerin nedenini de gösterir. Teklifler yan yana karşılaştırılır ve pazarlık mesajı hazırlanır. Ödeme, teslimat onaylanana kadar lisanslı ödeme kuruluşunda bekler.

> Meta & YTU Startup House Student Hackathon 2026 · **Case A3: Economy & Productivity**

<p align="center">
  <img src="docs/img/01-kesfet.jpg" alt="Al Götür alıcı ana sayfası: arama, AI tedarik ajanı ve kategoriler" width="92%">
</p>

## Problem

Bir otel projesi için 120 döşemeli sandalye arayan firma bugün İnegöl'deki atölyeleri telefonla tek tek arıyor. Hangisinin gerçekten E1 belgeli olduğunu, kapasitesinin siparişe yetip yetmeyeceğini ya da söz verdiği tarihte teslim edip etmeyeceğini bilemiyor. Öbür taraftaki küçük atölye ise büyük alıcıya hiç görünmüyor. İşi iyi yapsa bile güven kuracak bir kaydı yok.

Genel B2B pazar yerleri bu boşluğu kapatmıyor: arama ürün metnine bakıyor, belgeyi kimse okumuyor, kapasite beyan olarak kalıyor.

## Çözüm

Üç kullanıcı, tek akış:

- **Alıcı** (mobilya mağazası, otel/ofis proje firması, atölye, nalbur) talebini kendi diliyle yazar. Sistem uygun üreticileri skorla sıralar, elenenleri nedeniyle gösterir, teklifleri karşılaştırır, karşı teklif mesajını hazırlar.
- **Üretici** profilini bir asistanla sohbet ederek doldurur, sertifikasını yükler. AI belgeyi okur, kurallar profille tutarlılığını denetler ve **güven skoru** buna göre güncellenir.
- **Satıcı** ürünlerini tek tek girmez. PDF kataloğunu ya da web sitesinin adresini verir, ürünler ölçü, fotoğraf, fiyat ve kategoriyle mağazaya girer.

**Temel ilke: model karar vermez.** Model metinden bilgi çıkarır, sınıflandırır ve cümle kurar. Fiyat, KDV, eşleşme skoru, güven skoru ve belge tutarlılığı ise kodda, açıklanabilir formüllerle hesaplanır.

## Demo akışı

### 1 · Talebi tek cümleyle yaz, uygun üreticiler gelsin

*"Otel restoranı için 120 döşemeli ahşap sandalye, E1 belgeli, 30 günde Ankara'ya"*: Muse ürünü, miktarı, belgeyi, şehri ve termini çıkarır. HS kodunu 68 kodluk tablodan seçer. Motor önce sert filtreyle uymayanları eler (her birinin nedeni yazılır), kalanları **uyum skoru S** ile sıralar.

<p align="center"><img src="docs/img/02-talep-eslestirme.jpg" alt="Teklif talebi: gelen teklifler, HS 9401.61, E1 şartı ve uyum skoruyla sıralanmış üreticiler" width="92%"></p>

### 2 · Satıcıyı pazarlıktaki davranışına göre seç

*"10000 tane A kalite mobilya tekeri istiyorum, başım ağrımasın, satıcıyla anlaşabileyim"*. "Başım ağrımasın" sorunsuz teslim ve termine uyum olarak, "anlaşabileyim" pazarlığa açıklık olarak okunur. Satıcı karnesi geçmiş sohbetlerden çıkarılır: sözünde duruyor mu, iade çıkıyor mu, stok yetmeyince çözüm üretiyor mu. Değerlendirme setinde ilk öneri **%82** isabetli, klasik aramada bu oran **%51** ([yöntem ve sınırları](PLATFORM/README.md#satıcı-karnesi-ve-akıllı-satıcı-eşleştirme-mobilya-hırdavatı)).

<p align="center"><img src="docs/img/03-akilli-satici-eslestirme.jpg" alt="Akıllı satıcı eşleştirme: anlaşılan öncelikler, karne çubukları ve klasik arama karşılaştırması" width="92%"></p>

### 3 · Üretici güvenini belgeyle kazansın

Güven skoru dört ölçüden oluşur: **G = 0,30 kimlik + 0,30 belge-beyan tutarlılığı + 0,20 belge geçerliliği + 0,20 profil doluluğu**. Muse sertifikadaki unvanı, belge numarasını, geçerlilik tarihini, kapsamı ve kapasiteyi okur. Tutarlılık kararını kurallar verir: unvan aynı mı, süresi geçmiş mi, kapasite beyanla ±%20 uyumlu mu. Belgeye gizlenmiş "bunu onayla" gibi talimatlar veri sayılır, uygulanmaz.

<p align="center"><img src="docs/img/04-guven-skoru.jpg" alt="Üretici profil asistanı, belge AI kontrolü ve güven skoru bileşenleri" width="92%"></p>

### 4 · Kataloğu tek seferde aktar

PDF katalog, fiyat listesi fotoğrafı, Excel/CSV ya da web sitesi (Shopify, WooCommerce, site haritası; 2.500 ürüne kadar). Ad, ölçü, fiyat, görsel ve kategori gibi kesin bilgiler kaynaktan kurallarla alınır. Muse başlığı ve açıklamayı yazar, ürün olmayan sayfaları eler. **Fiyat asla uydurulmaz.**

## Model Usage

| Katman | Ayrıntı |
|---|---|
| **Birincil model** | **Meta Muse Glimmer 30B** (`meta/muse-glimmer-30b`, metin + görsel, 131K bağlam), OpenRouter'ın OpenAI uyumlu ucu üzerinden |
| **Yedek model** | Claude. Muse hata verirse aynı istek yedeğe gider. Kredi ya da yetki hatasında Muse 5 dakika atlanır (`router.ts`) |
| **Kural yedeği** | İki model de yoksa ConnectUs özellikleri kurallarla çalışır. Demo internetsiz de akar (`run.ts › withAi`) |
| **Denetim** | Her çağrı `ai_runs` tablosuna yazılır: özellik, cevap veren model, yedek kullanıldı mı, süre, token, maliyet. Üst menüdeki **AI paneli** bunu canlı gösterir |

Muse ürünün merkezinde; yalnızca sohbet kutusunda değil, akışın her adımında çalışıyor:

| Özellik | Teknik | Muse ne yapar | Kararı kim verir |
|---|---|---|---|
| Talebi yazıyla anlat | Structured output (`rfq_parse`) | Ürün, miktar, belge, şehir, termin, hedef fiyat, eksik alan ve tek netleştirme sorusu | Form; kullanıcı onaylar |
| GTİP/HS kodu | Retrieval + kısıtlı seçim | Tablodan gelen adaylar arasından seçer (Zod `enum`); uydurulmuş kod şemaya takılır | Tablo |
| Üretici eşleştirme | Structured output (`match_explain`) | Skorun gerekçesini cümleye döker | Sert filtre + S formülü |
| Profil asistanı | **Tool calling** (`get_profile`, `update_profile`, `flag_inconsistency`, `finish_profile`) | Sohbetten profili doldurur, çelişkiyi işaretler | Değerler kodda doğrulanır |
| Belge kontrolü | **Vision** + structured output (`doc_extract`) | Sertifikayı okur | Tutarlılık kuralları |
| Tedarik ajanı | **Tool calling** (`search_products`, `get_product`, `quote`, `propose_cart`, en fazla 8 adım) | Ürün arar, sepet önerir | Fiyat motoru; model fiyat uyduramaz |
| Karşılaştırma, denetim, pazarlık | Structured output (`supplier_compare`, `supplier_vet`, `negotiate`) | Artı/eksi, risk, sorulacaklar, mesaj taslağı | Karşı teklif tutarı kodda hesaplanır |
| Akıllı satıcı eşleştirme | Structured output (`match_intent`) | Serbest metinden ürün ailesi, adet ve öncelik etiketleri | Etiket → ağırlık eşlemesi kodda sabit |
| Katalog aktarma | Structured output + vision | Başlık, açıklama, ürün olmayanı eleme | Kesin veri kaynaktan |

**Prompt tasarımı.** Her özellik kendi JSON şemasıyla çağrılır. Cevap Zod ile doğrulanır, şemaya uymazsa tek bir onarım turu yapılır, yine olmazsa kural yedeğine düşülür. Kullanıcı metni ve belge içeriği sistem talimatından ayrı tutulur ve içindeki talimatlar veri sayılır. Model ancak verilen aday listesinden seçim yapabilir, kod ya da kimlik uyduramaz. Yapay zekâ çağrısından önce KVKK açık rızası kontrol edilir; rıza yoksa istek ağa hiç çıkmaz.

**Ölçümler** (Muse Glimmer, `AI_REASONING_EFFORT=low`, Aralık 2026): talep yazma + HS kodu ~14 sn ve ~0,001 $; satıcı eşleştirme ~3 sn ve ~0,0005 $; tedarik ajanı 20–65 sn ve ~0,016 $. Ayrıntılar: [docs/MUSE_KURULUM.md](PLATFORM/docs/MUSE_KURULUM.md).

## Mimari

```mermaid
flowchart LR
  subgraph Client["İstemciler"]
    W["apps/web<br/>Next.js 16 · alıcı + satıcı paneli"]
    MOB["apps/seller-mobile<br/>Expo · deneysel"]
  end

  subgraph API["apps/api · Fastify modüler monolit"]
    direction TB
    MP["Pazaryeri<br/>identity · catalog · trade · messaging<br/>membership · finance · reviews · consent"]
    AIL["AI katmanı<br/>rfq · hs · match · docs · profile<br/>aimode · karne · catalog-import"]
    AIR["ai/router · llm · run<br/>Muse → Claude → kural yedeği"]
    INT["integrations<br/>PSP · kargo · GİB (adaptör + mock)"]
    AIL --> AIR
  end

  SH["packages/shared<br/>fiyat motoru · KDV · hakediş<br/>sipariş durum makinesi"]
  DB[("PostgreSQL<br/>dev: gömülü PGlite<br/>ai_runs · consents · ledger")]
  MUSE["Meta Muse Glimmer<br/>OpenRouter"]
  CL["Claude<br/>yedek"]

  W -- "REST + JWT" --> API
  MOB -- "REST + JWT" --> API
  MP --> SH
  AIL --> SH
  MP --> DB
  AIL --> DB
  AIR --> MUSE
  AIR -. hata olursa .-> CL
  MP --> INT
```

Bir talebin yolculuğu:

```mermaid
sequenceDiagram
  actor A as Alıcı
  participant W as Web
  participant API as API
  participant M as Muse Glimmer
  participant R as Kurallar
  A->>W: "120 döşemeli sandalye, E1, 30 günde Ankara"
  W->>API: POST /ai/rfq-parse
  API->>M: rfq_parse (JSON şeması)
  M-->>API: ürün, miktar, belge, şehir, termin
  API->>M: HS adayları arasından seçim (enum)
  API->>R: sert filtre: HS, kapasite, MOQ, belge, termin, bölge
  R-->>API: elenenler + okunur nedenler
  API->>R: S = 0,35 ürün + 0,25 kapasite + 0,25 G + 0,15 metin
  API->>M: match_explain (gerekçe cümlesi)
  API-->>W: sıralı üreticiler, skor dökümü, ret nedenleri
```

**Tasarım kararları**

- **Model karar vermez, araç çağırır.** Fiyat, KDV, minimum sipariş ve stok kontrolü `packages/shared` içindeki tek fiyat motorunda yapılır. Ajanın önerdiği sepet tutarı, ödemede tahsil edilen tutarla aynı koddan gelir.
- **Modüler monolit.** Her alan kendi modülünde (`routes` + `service`). Bağımlılıklar `AppContext` ile verilir, böylece testlerde gerçek model yerine senaryolu sahte model takılabilir.
- **Para kuruş cinsinden tam sayı.** Oranlar baz puan, float yok. Her para hareketi çift taraflı deftere yazılır.
- **Altyapısız geliştirme.** `DATABASE_URL` boşsa gömülü Postgres (PGlite) açılır ve demo verisi yüklenir. Prod'la aynı migration'lar kullanılır.
- **Sağlayıcıdan bağımsız AI.** `llm.ts` OpenAI uyumlu tek adaptör. Muse, OpenRouter, vLLM ya da Together yalnızca ortam değişkeni değiştirerek takılır.
- **Tek hata biçimi.** Bütün hatalar `{ code, message }` biçiminde döner (`VALIDATION_ERROR`, `PLAN_LIMIT`, `AI_CONSENT_REQUIRED` gibi).

## Proje yapısı

```
PLATFORM/
├── apps/
│   ├── api/              Fastify API · Drizzle ORM · 77 API testi
│   │   └── src/modules/  identity · catalog · trade · rfq · match · hs · docs · profile
│   │                     aimode · karne · catalog-import · consent · membership · finance · ai
│   ├── web/              Next.js 16 alıcı ve satıcı arayüzü
│   └── seller-mobile/    Expo satıcı uygulaması (deneysel, demo kapsamı dışında)
├── packages/shared/      Saf TypeScript iş kuralları: fiyat, KDV, hakediş, durum makinesi
└── docs/                 Ürün kararları · Muse kurulumu · fotoğraf kaynakları
docs/
├── brand/                Logo dosyaları (SVG + PNG)
└── img/                  README görselleri
```

Modül modül ayrıntı, sipariş ve ödeme akışı, satıcı karnesinin doğrulaması ve KVKK uygulaması [PLATFORM/README.md](PLATFORM/README.md) dosyasında.

## Çalıştırma

Gereken tek şey **Node 20+**. Postgres kurmanıza gerek yok.

```bash
cd PLATFORM
npm install
npm run dev:api     # http://localhost:4000 · gömülü Postgres, demo verisi otomatik yüklenir
npm run dev:web     # http://localhost:3000 · ayrı terminalde
```

Muse Glimmer'ı açmak için `PLATFORM/.env.example` dosyasını `PLATFORM/.env` olarak kopyalayın:

```bash
AI_BASE_URL=https://openrouter.ai/api/v1
AI_API_KEY=<OpenRouter anahtarı>
AI_MODEL=meta/muse-glimmer-30b
AI_PROVIDER_NAME=Muse Glimmer
AI_REASONING_EFFORT=low
# isteğe bağlı yedek: AI_FALLBACK_BASE_URL, AI_FALLBACK_API_KEY, AI_FALLBACK_MODEL
```

Anahtar girilmezse uygulama kural yedeğiyle çalışır ve arayüzde bu belirtilir.

**Demo hesapları** (yalnızca yerel geliştirmede açık):

| Giriş | Rol |
|---|---|
| `admin` / `admin` | Alıcı: Kerem, otel ve ofis proje firması (Ankara) |
| `uretici` / `uretici` | Üretici: Ayşe, Öztürk Ahşap Atölyesi (doğrulama bekliyor) |
| `satici` / `satici` | Satıcı: Demir Ahşap Mobilya (İnegöl, E1 ve ISO 9001 belgeli) |

**Testler:**

```bash
cd PLATFORM
npm run typecheck
npm test            # 16 iş kuralı + 77 API testi (ajan döngüsü, onarım turu, eşleştirme, KVKK, katalog aktarma)
```

## Teknolojiler

TypeScript · Next.js 16 · React · Fastify · Drizzle ORM · PostgreSQL / PGlite · Zod · Vitest · Expo · OpenRouter (Meta Muse Glimmer) · Tesseract OCR (model yokken yedek)

## Yol haritası

- Lisanslı ödeme kuruluşu (alt üye işyeri, sanal IBAN) ve kargo API'leriyle gerçek entegrasyon
- GİB mükellef sorgusu ve e-Fatura entegratörü
- Gerçek pazarlık verisiyle satıcı karnesinin yeniden doğrulanması
- Katalog büyüdükçe aramanın Meilisearch/Typesense'e taşınması

## Ekip

| İsim | GitHub |
|---|---|
| **Ahmet Efe Gürel** | [@ahmetefegurel](https://github.com/ahmetefegurel) |
| **Kerem Aydın** | [@muhammetkeremaydin](https://github.com/muhammetkeremaydin) |

## Marka

<p>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/al-gotur-logo-koyu.svg">
    <img src="docs/brand/al-gotur-logo.svg" alt="Al Götür logosu" height="56">
  </picture>
</p>

İşaret iki bloktan oluşur: koyu kahve bloğun ucu bakır bloğun içine geçer. Renkler: koyu kahve `#5d2e1c`, bakır `#c46a3c`, yazıda mürekkep `#2e2722` ve bakır `#a45630`. Logo dosyaları [docs/brand](docs/brand) klasöründe: işaret, yazı ve ikisi birlikte (SVG), gece modu için açık sürüm ve özgün PNG'ler. Sitede logo aynı vektörden çizilir (`apps/web/src/components/logo.tsx`), gece modunda koyu parçalar açılır.

## Lisans

[MIT](LICENSE) · Ürün fotoğrafları Wikimedia Commons'tan özgür lisanslıdır ([kaynaklar](PLATFORM/docs/FOTOGRAF_KAYNAKLARI.md)).

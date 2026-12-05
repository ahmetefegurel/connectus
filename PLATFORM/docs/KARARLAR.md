# Ürün kararları ve kodda karşılıkları

Bu kararlar bağlayıcıdır. Yeni geliştirmeler bunlara uymak zorundadır.

| # | Karar | Kodda nerede |
|---|---|---|
| 1 | Yurt içi üretici/toptancı → yurt içi toptancı/perakendeci. İhracat Faz 2-3'te, ithalat kapsam dışı | Para birimi tek: TL (kuruş integer) |
| 2 | İlk dikey: **mobilya ve hırdavat** (5 Aralık 2026 kararı; önceki: İstanbul hazır giyim) | `seed-catalog.ts` kategorileri, `modules/hs/hs-codes.json` |
| 3 | Hedef alıcı: mobilya mağazaları, otel/ofis proje firmaları, mobilya atölyeleri, nalburlar | Alıcı web akışı, teklif talebi + AI eşleştirme |
| 4 | Fabrika + toptancı, doğrulanmış üreticiye "Üretici / Fabrika" rozeti | `organizations.sellerKind`, `manufacturerBadge`; rozet yalnızca MANUFACTURER beyanlıya verilebilir (`admin/routes.ts`) |
| 5 | Faturasız satış yok | Kargolama ve hakediş öncesi ETTN zorunlu (`trade/service.ts` → `shipOrder`, `releaseToSeller`); KDV dahil/hariç fiyat (`products.vatIncluded`) |
| 6 | MVP: hazır stok (koli/kutu/palet, düşük MOQ) + teklif talebiyle üretim siparişi | `packTypeEnum` SERI/KOLI, `priceLine`, `validateTiers` |
| 7 | Yalnızca vergi levhalı tacirler (VKN veya TCKN'li şahıs şirketi) | `detectTaxId` + GİB doğrulama adaptörü (`identity/routes.ts`) |
| 8 | Satıcı mobil, alıcı responsive web | `apps/seller-mobile`, `apps/web` |
| 9 | Platform kargosu + satıcının kendi kargosu (takip no zorunlu) + ambar/araç (fiş fotoğrafı + PIN) | `CARRIERS`, `shipOrder`, `deliverWithPin`, `syncCarrierDeliveries`; anlaşmalı kargo `shipments.platformContracted` ile ödüllendirme için işaretlenir |
| 10 | Lisanslı PSP, alt üye işyeri, sanal IBAN havuzu; para platforma girmez | `PspAdapter`; defterde `PSP_ESCROW` |
| 11 | Kart + ticari kart taksiti + PSP havuzlu havale. Vadeli Faz 2 | `paymentMethodEnum` |
| 12 | Komisyon ile ödeme maliyeti ayrı; %2-4 hizmet bedeli, promosyon; vade farkı alıcıya şeffaf | `FeeConfig`, `computeSettlement`, `quoteBuyerCharge`, `organizations.platformFeeRateOverride` |
| 13 | 48-72 saat otomatik kabul + Hızlı Onay; yeni satıcıda 5-7 gün | `DEFAULT_HOLD_POLICY` (0-2 sipariş: 7 gün, 3+: 5 gün, 10+: 72 saat, 25+: 48 saat), `confirmReceipt`, `autoReleaseDue` |
| 14 | 2-3 kişilik saha ekibi | Doğrulama yöntemi `FIELD_VISIT` |
| 15 | İstanbul: belge + fiziksel doğrulama; diğer iller: belge + görüntülü görüşme | `verificationMethodEnum`, `POST /admin/sellers/:id/verify` |
| 16 | Telefon/IBAN maskele + uyar, yasaklama | `maskContactInfo`, `LEAKAGE_WARNING`, `GET /admin/leakage` |
| 17 | MVP'de manuel ihtilaf; açılış videosu + kargo tartısı; kısmi bloke; keyfi iade yok | `openDispute` (video zorunlu, yalnızca MISSING/WRONG_ITEM/DEFECTIVE, kısmi serbest bırakma), `resolveDispute`, `shipments.carrierWeightKg` |
| 18 | Yalın MVP, ~3 ay | Modüler monolit, mock adaptörler |
| 19 | En pratik stack + hazır arama servisleri | TypeScript monorepo; arama şimdilik Postgres, sonra Meilisearch/Typesense |
| 20 | TR veri merkezi öncelikli | Standart Postgres, sağlayıcıdan bağımsız |
| 21 | Kodlama ve PSP öncesi avukat + mali müşavir | Oranlar konfigürasyonda, onaya açık |

## Teknik kararlar (ADR özeti)

- **Para:** Tüm tutarlar kuruş cinsinden integer, oranlar baz puan (bps). Float yok. Yuvarlama half-up.
- **Defter:** Her para hareketi dengeli çift taraflı kayıt; dengesiz kayıt atılırsa istisna fırlatılır.
- **Sipariş:** Satıcı başına bir sipariş, tek ödeme (checkout) birden çok siparişi kapsayabilir.
- **Durum makinesi:** Geçişler yalnızca `packages/shared/src/order.ts` içindeki tablo üzerinden.
- **Yerel geliştirme:** PGlite ile altyapısız; prod ile aynı migration'lar.
- **JSONB beden dağılımı:** Postgres anahtar sırasını korumaz, gösterimde `orderedAssortment()` kullanılmalı.
- **Mobil:** Workspace dışında bağımsız Expo projesi; paylaşılan sabitler kopyalanır (Metro + workspace bağlama karmaşıklığından kaçınmak için).

# Al Götür Satıcı Mobil Uygulaması

Merter / Osmanbey / Güngören üreticileri ve toptancıları için satıcı uygulaması:
ürün ekleme (seri/koli), sipariş yönetimi (fatura → kargo → teslimat kodu), mesajlaşma.

Expo (SDK 58) + expo-router + TypeScript. **Bağımsız bir npm projesidir**; kök `package.json`
workspaces listesinde yer almaz (React Native + workspace hoisting sorunlarından kaçınmak için).

## Çalıştırma

```bash
cd apps/seller-mobile
npm install
npx expo start
```

Açılan QR kodu telefondaki **Expo Go** uygulamasıyla okutun veya `a` (Android emülatör) / `i` (iOS simülatör) tuşuna basın.

### API adresi

Uygulama API'ye `EXPO_PUBLIC_API_URL` ortam değişkeniyle bağlanır. Verilmezse `http://localhost:4000` kullanılır.

- **Simülatör / emülatör:** varsayılan çoğunlukla yeterlidir (Android emülatörde `http://10.0.2.2:4000` gerekebilir).
- **Fiziksel telefon:** `localhost` telefonun kendisidir. Bilgisayarınızın yerel ağ (LAN) IP adresini verin;
  telefon ve bilgisayar aynı Wi-Fi ağında olmalı:

```bash
# macOS'ta IP öğrenmek için: ipconfig getifaddr en0
EXPO_PUBLIC_API_URL=http://192.168.1.20:4000 npx expo start
```

İsterseniz `apps/seller-mobile/.env.local` dosyasına `EXPO_PUBLIC_API_URL=...` yazabilirsiniz (git'e girmez).

### Kontroller

```bash
npx tsc --noEmit      # tip kontrolü (npm run typecheck)
npx expo-doctor       # bağımlılık / yapılandırma kontrolü
```

## Klasör yapısı

```
app/                    expo-router ekranları
  _layout.tsx           kök Stack + AuthProvider
  index.tsx             oturuma göre yönlendirme
  login.tsx             giriş
  (tabs)/               Ürünlerim, Siparişler, Mesajlar, Hesap
  products/new.tsx      Ürün Ekle
  orders/[id].tsx       sipariş detayı + fatura / kargo / teslimat kodu / iptal
  messages/[id].tsx     sohbet (5 sn'de bir yenilenir)
src/lib/
  api.ts                fetch sarmalayıcı (token, {code, message} hataları) + uç noktalar
  auth.tsx              oturum context'i (token SecureStore'da)
  format.ts             TL/kuruş, paket etiketi, tarih
  constants.ts          packages/shared'dan kopyalanan sabitler (durum etiketleri, beden sırası)
  types.ts              API yanıt tipleri
src/components/         ortak arayüz parçaları
```

Tüm tutarlar API'de **kuruş** (tam sayı) olarak tutulur; ekranda TL gösterilir, fiyat girişinde TL → kuruş çevrilir.

`src/lib/constants.ts` içindeki sabitler `packages/shared` ile aynıdır (Metro + workspace bağlantısı kapsam dışı).
`packages/shared` değişirse buradaki kopyaları da güncelleyin.

## Yapılacaklar (TODO)

- **Fotoğraf yükleme:** Ürün ve ambar fişi fotoğrafları şimdilik yalnızca telefonda seçiliyor. Nesne depolamaya
  (S3/R2 vb.) yükleme uç noktası gelince URL'ler gönderilecek. Şu an ürün eklemede `images: []`, kargo
  formunda (ambar / kendi aracı) yer tutucu bir `proofPhotoUrl` gönderiliyor — kodda `TODO: upload to object storage` olarak işaretli.
- **Push bildirimleri:** Yeni sipariş, yeni mesaj ve "fiyatlarını teyit et" hatırlatmaları için `expo-notifications`
  + API tarafında cihaz token kaydı. Mesajlar şimdilik 5 sn'de bir yenileniyor.
- **WhatsApp hatırlatma deep link:** WhatsApp'tan gelen "Fiyatlarım güncel" hatırlatmasındaki bağlantı uygulamayı
  doğrudan açmalı (`tedarikhub-satici://products` şeması `app.json` içinde tanımlı; universal link / App Links ve
  tek tık teyit akışı yapılacak).
- Ürün düzenleme ekranı (stok / fiyat kademesi / aktif-pasif: `PATCH /seller/products/:id` istemcide `api.updateProduct` olarak hazır).
- Kayıt ve belge yükleme (şimdilik web'den yapılıyor).

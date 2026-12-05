# Muse Glimmer kurulumu

Uygulamanın AI özellikleri **Meta Muse Glimmer 30B** ile çalışır. Model OpenRouter üzerinden çağrılır.

## Adresler

| Ne | Adres |
|---|---|
| Model API'si (OpenRouter) | `https://openrouter.ai/api/v1` |
| Model adı | `meta/muse-glimmer-30b` (metin + görsel, 131K bağlam) |
| Bizim API (yerelde) | `http://localhost:4000` (bağlantı durumu: `/ai/status`) |
| Site (yerelde) | `http://localhost:3000` |

Uygulama henüz bir sunucuya kurulmadı; `localhost` adresleri yalnızca çalıştıran bilgisayarda açılır.

## Bağlama

1. `PLATFORM/.env.example` dosyasını `PLATFORM/.env` olarak kopyalayın (zaten varsa onu açın).
2. `AI_PROVIDER=mock` satırı varsa silin. Bu satır sahte test modelini açar.
3. Şunları yazın:

```
AI_BASE_URL=https://openrouter.ai/api/v1
AI_API_KEY=<OpenRouter anahtarı>
AI_MODEL=meta/muse-glimmer-30b
AI_PROVIDER_NAME=Muse Glimmer
AI_REASONING_EFFORT=low
```

4. API'yi yeniden başlatın: `npm run dev:api`.
5. Kontrol: `http://localhost:4000/ai/status` adresinde `"mock": false` ve `"model": "meta/muse-glimmer-30b"` görünmeli. Arayüzdeki "AI test modu" rozeti kaybolur.

**Anahtar:** `.env` Git'e girmez. Anahtarı repoya, sohbete ya da mesaja yazmayın; ekipte herkes kendi `.env` dosyasına girer. Paylaşılmış bir anahtarı OpenRouter panelinden yenileyin.

## Neden `AI_REASONING_EFFORT=low`

Muse Glimmer cevap vermeden önce düşünür, düşünme kapatılamaz ("Reasoning is mandatory"). `low` düşünme bütçesini yaklaşık yarıya indirir; cevap kalitesi testlerde değişmedi.

| Özellik | Varsayılan | `low` |
|---|---|---|
| Satıcı eşleştirme (istek ayrıştırma) | 16 sn | 3 sn |
| Talep yazma (RFQ ayrıştırma + HS kodu) | 27 sn | 14 sn |
| Tedarik ajanı (araç kullanarak ürün arar, fiyatlar) | 91 sn | 20–65 sn |

Düşünme jetonları da `max_tokens` içinden sayılır. Çok düşük `max_tokens` boş cevap döndürür; varsayılan 1500 yeterli.

## Maliyet (Aralık 2026 ölçümü)

| Özellik | Bir çağrı |
|---|---|
| Tedarik ajanı | ~0,016 $ (≈38K giriş, ≈2K çıkış jetonu) |
| Talep yazma | ~0,001 $ |
| HS kodu önerisi | ~0,0005 $ |
| Satıcı eşleştirme | ~0,0005 $ |

Her çağrı süre, jeton ve maliyetiyle AI panelinde (`/ai/runs`) görünür.

## Test edilenler

Gerçek modelle denenip çalıştığı görülenler: satıcı eşleştirme, talep yazma + HS kodu, tedarik ajanı (kafe seti, otel komodini; fiyat hesapları doğru).

Henüz gerçek modelle denenmeyenler: teklif karşılaştırma, pazarlık, belge kontrolü, satıcı tarafı AI ekranları (profil asistanı, teklif önerisi).

## Demo notları

- Tedarik ajanının süresi değişken (aynı soru 20 sn de sürebiliyor, 65 sn de). Canlı gösterimde kısa ve net bir soruyla başlayın.
- Ajan 8 adım içinde bitiremezse araçsız son bir çağrıyla bulduklarından öneri yazar; boş cevap dönmez.
- Model hiç yoksa ya da hata verirse ConnectUs özellikleri kural yedeğiyle çalışır. `AI_FALLBACK_*` doldurulursa istek yedek modele (Claude) gider.

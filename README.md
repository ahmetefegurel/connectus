# ConnectUs

**Case: A3: Economy & Productivity** · Meta & YTU Startup House Student Hackathon 2026

Tekstil üreticisi (İstanbul + Bursa) kendini bir kez AI'a anlatır ve belgeleriyle kanıtlar; alıcı tek cümlelik talep yazar, doğrulanmış üreticileri ve neden uygun olduklarını görür, teklifleri tek ekranda alır.

> Bu README hackathon boyunca doldurulur. Ekran görüntüleri, mimari ve ölçülen maliyetler S10'da eklenecek.

## Çalıştırma

```bash
cp .env.example .env.local   # anahtarları doldur
npm install
npm run smoke                # model erişim testi (5 test)
npm run dev                  # http://localhost:3000
```

| Komut | İş |
|---|---|
| `npm run dev` | Yerel geliştirme |
| `npm run smoke` | Model: Türkçe metin, structured output, tool calling, embedding, görsel girdi |
| `npm test` | Birim testleri (vitest) |
| `npm run typecheck` | TypeScript kontrolü |

## Mimari

Next.js (App Router, TypeScript, Tailwind) hem arayüzü hem API'yi taşır. Supabase Postgres + pgvector veriyi ve embedding'leri, Supabase Storage belge görsellerini tutar. Model çağrıları yalnızca `lib/ai/` altından yapılır; filtreler, skor formülleri ve tutarlılık kuralları `lib/match/` altında deterministik koddur.

## Model Usage

| Model | Sağlayıcı | Nerede | Nasıl |
|---|---|---|---|
| Muse Glimmer 30B (`meta/muse-glimmer-30b`) | Vercel AI Gateway (yedek: OpenRouter / Together) | RFQ ayrıştırma, HS kodu seçimi, keşif ajanı, belge görsel analizi, teklif karşılaştırma | Zod şemalarıyla structured output, tool calling ajanı, görsel girdi |
| Embedding modeli (`EMBED_MODEL`) | Vercel AI Gateway | HS kodu getirme, üretici eşleştirme | pgvector kosinüs benzerliği, sonra kural + formül |

Sağlayıcı tek ortam değişkeniyle değişir: `LLM_PROVIDER=gateway | openrouter | together` (`lib/ai/client.ts`).

## Lisans

MIT

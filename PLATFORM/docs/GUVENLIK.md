# Güvenlik

Al Götür para, fatura ve ticari yazışma taşıyan bir pazar yeri. Bu belge hangi standartlara baktığımızı, neyi test ettiğimizi, ne bulup düzelttiğimizi ve neyin açık kaldığını anlatır. Tarih: 6 Aralık 2026.

## Baktığımız standartlar

| Standart | Bizim için anlamı |
|---|---|
| **OWASP API Security Top 10 (2023)** | Uygulamanın tamamı bir API: nesne düzeyinde yetki (API1), kimlik doğrulama (API2), alan düzeyinde yetki ve toplu atama (API3), kaynak tüketimi (API4), işlev düzeyinde yetki (API5), hassas iş akışları (API6), SSRF (API7), yanlış yapılandırma (API8) |
| **OWASP Top 10** ve **ASVS** | Oturum ve şifre saklama (V2/V3), erişim denetimi (V4), girdi doğrulama (V5), güvenlik başlıkları ve yapılandırma (V14) |
| **PCI DSS 4.0** | Kart bilgisi bizim sunucumuza hiç gelmez; ödeme sayfası lisanslı ödeme kuruluşunda (PSP) açılır. Bu, kapsamı en dar seviyede (SAQ A) tutar. Kart numarası saklayan ya da işleyen tek satır kod yok |
| **KVKK (6698) teknik tedbirler** | Erişim yetkisi, şifreleme, kayıt tutma, açık rıza (ayrıntı: README › KVKK ve izinler) |
| **6563 / ETBİS** | Ticari ileti onayı ayrı tutulur; ETBİS kaydı yayın öncesi yapılacaklarda |

## Nasıl test ettik

1. **Kod incelemesi, rota rota:** 77 API ucunun hepsi; her birinde kimlik doğrulama, nesnenin isteği yapan firmaya ait olup olmadığı ve gövdeden yazılabilen alanlar.
2. **İş mantığı incelemesi:** sepet, ödeme, sipariş durum makinesi, iade, itiraz, hakediş, üyelik, teklif talebi.
3. **Canlı saldırı denemeleri** (çalışan API'ye): kaba kuvvet giriş, sahte (`alg: none`) belirteç, başka kökenden CORS isteği, geliştirme uçları, ücretsiz paket yükseltme.
4. **Bağımlılık taraması:** `npm audit`: 0 açık.
5. **Otomatik testler:** `apps/api/src/security.test.ts` her denemeyi kalıcı test olarak tutar.

## Sağlam bulunanlar

- **Fiyat sunucuda:** sepette fiyat, toplam, KDV ve komisyon istemciden alınmaz; hepsi fiyat motorundan gelir. Paket sayısı pozitif tam sayı, minimum sipariş ve kademe fiyatı zorunlu.
- **Nesne yetkisi:** siparişler, mesajlar, teklifler, yorumlar, ürünler, katalog aktarma işleri ve finans kayıtları yalnızca ilgili firmaya açık. Başka firmanın kaydı kimliğiyle (IDOR) okunamıyor.
- **Toplu atama yok:** tüm gövdeler katı şemadan geçiyor, bilinmeyen alanlar atılıyor.
- **Ödeme bildirimi** imzalı, tutar birebir eşleşmeli, tekrar gelirse ikinci kez işlenmiyor.
- **Sipariş durumları** satır kilidiyle değişiyor; aynı sipariş iki kez onaylanamıyor, iade ödenenden büyük olamıyor, muhasebe kayıtları her seferinde denkleşiyor.
- **Şifreler** scrypt ile tuzlanarak saklanıyor, karşılaştırma sabit sürede.
- **SSRF:** katalog aktarma yalnızca genel internet adreslerine gidiyor; DNS çözülüyor, özel ağ adresleri ve her yönlendirme yeniden denetleniyor; boyut ve süre sınırı var.
- **XSS:** web arayüzünde ham HTML basan hiçbir yer yok; model cevapları bile React düğümü olarak çiziliyor.
- **Yapay zekâ:** rıza yoksa modele hiç gidilmiyor; model fiyat ya da yetki kararı vermiyor, yalnızca araç çağırıyor.

## Bulunan ve düzeltilenler

| # | Sorun | Etki | Düzeltme |
|---|---|---|---|
| 1 | **İstek sınırı yoktu** | Şifre deneme yanılmayla kırılabilir, toplu sahte hesap açılabilir, ücretli yapay zekâ çağrıları sınırsız tetiklenebilirdi | Giriş: IP başına dakikada 10. Kayıt: 10 dakikada 5. Yapay zekâ uçları: kullanıcı başına dakikada 30. Genel: IP başına dakikada 600. Aşınca `429` ve bekleme süresi |
| 2 | **Teslim PIN'i deneme yanılmayla bulunabilirdi** | Satıcı, alıcının 6 haneli teslim kodunu deneyip siparişi "teslim edildi" yapabilir, ödeme süresini başlatabilirdi | PIN denemesi kullanıcı başına 15 dakikada 5 |
| 3 | **Ücretli paket ödemesiz açılıyordu** | Satıcı tek istekle Altın pakete geçip komisyonu düşürebilir, limitleri kaldırabilirdi | Ödeme altyapısı yoksa ücretli pakete geçiş `503`. Demo modunda (mock ödeme) ücret tahsil edilmiş sayılmaya devam ediyor |
| 4 | **Ödeme simülasyonu ve hızlı girişler `NODE_ENV` unutulunca açıktı** | "staging" gibi bir sunucuda herkes ödemeyi "yapıldı" işaretleyebilir, `admin/admin` ile girebilirdi | Yalnızca açıkça geliştirme/test ortamında açık. Prod'da açılmaya çalışılırsa sunucu başlamıyor |
| 5 | **Aynı vergi numarasıyla kendi ürününü alma** | Satıcı ikinci bir alıcı hesabıyla sahte sipariş verip güven geçmişini şişirebilirdi | Ödemede alıcı ve satıcının vergi numarası karşılaştırılıyor |
| 6 | **Kapanmış teklif talebi sızıyordu** | Satıcı, AI teklif önerisi ucundan kapanmış bir talebin hedef fiyatını görebiliyordu | Talep sayfasıyla aynı kural: kapanmış talebi yalnızca teklif vermiş satıcı görür |
| 7 | **CORS her siteye açıktı** | Başka bir site kullanıcının tarayıcısından API'yi çağırabilirdi | Prod'da yalnızca `CORS_ORIGINS` listesindeki siteler |
| 8 | **Güvenlik başlıkları yoktu** | Sayfa başka sitede iframe ile gösterilip tıklama hilesi yapılabilirdi; MIME koklama | API ve web: `X-Frame-Options`, `nosniff`, `Referrer-Policy`, CSP (`frame-ancestors 'none'`), HSTS, `Permissions-Policy` |
| 9 | **Belirteç algoritması sabit değildi** | Algoritma karışıklığı saldırılarına kapı | Yalnızca HS256 imzalanır ve kabul edilir; `alg: none` reddediliyor (testli) |
| 10 | **Giriş, kayıtlı e-postayı sızdırabiliyordu** | Kullanıcı yoksa şifre kontrolü atlandığı için yanıt süresinden kayıtlı e-posta anlaşılabilirdi | Kullanıcı yoksa da aynı süre harcanıyor |
| 11 | **E-posta büyük/küçük harf duyarlıydı** | Aynı adresle iki hesap açılabiliyordu | Kayıt ve giriş küçük harfle karşılaştırıyor |
| 12 | **Zayıf JWT anahtarıyla başlayabiliyordu** | Kısa anahtar kaba kuvvetle kırılabilir | Geliştirme dışında anahtar en az 32 karakter olmalı |

## Açık kalanlar (yayından önce)

- **Stok ayırma:** stok ödeme anında düşüyor; aynı son stoğa iki alıcı aynı anda ödeme yaparsa fazla satış olur ve satıcı birini iptal edip iade eder. Çözüm: ödeme sayfası açılınca stoğu süreli ayırmak (süresi dolanı geri bırakan bir iş gerekir).
- **Abonelik:** gerçek PSP abonelik bildirimiyle paket açma, `renewsAt` dolunca pakete düşürme, sipariş anındaki komisyon oranını siparişe yazma.
- **Ödeme isteğinde tekrar anahtarı:** çift tıklamada iki ödeme sayfası açılmasın diye `Idempotency-Key`.
- **Ekip rolleri:** şu an her firmada tek kullanıcı (sahip) var. Ekip kullanıcıları gelince IBAN ve paket değişikliği yalnızca sahibe açılmalı.
- **Alıcı paket limitleri** (aktif talep sayısı) gösteriliyor ama henüz uygulanmıyor.
- **Belirteç saklama:** belirteç tarayıcı deposunda; XSS yüzeyi olmadığı için risk düşük. Yine de `HttpOnly` çereze geçiş ve kısa ömürlü belirteç + yenileme belirteci planlı.
- **Betik kısıtlı CSP:** Next.js satır içi betikleri için nonce altyapısıyla.
- **İstek sınırı tek sunucuda bellek içi;** birden fazla sunucuda Redis'e taşınmalı. Vekil arkasında `TRUST_PROXY=true` açılmalı ki gerçek istemci IP'si sayılsın.
- Bağımsız sızma testi, KVKK saklama sürelerini uygulayan silme işi.

## Prod ortam değişkenleri

```
NODE_ENV=production
JWT_SECRET=<en az 32 karakter rastgele>
CORS_ORIGINS=https://alanadi.com.tr
TRUST_PROXY=true          # nginx / yük dengeleyici arkasındaysa
```

`ENABLE_DEV_ROUTES` ve `IMPORT_ALLOW_PRIVATE` prod'da açılamaz; açılırsa sunucu başlamaz.

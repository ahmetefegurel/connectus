import { DATA_CONTROLLER as C, LEGAL_VERSION, type LegalDocSlug } from "@tedarikhub/shared";

/**
 * Yasal metinler. Platformun kodda gerçekten işlediği verilere göre yazıldı (bkz. apps/api/src/db/schema.ts).
 * TASLAKTIR: köşeli parantezli şirket bilgileri doldurulmalı ve yayına almadan önce hukuk danışmanına onaylatılmalıdır.
 */
export type Block = string | { list: string[] } | { table: { head: string[]; rows: string[][] } } | { note: string };
export interface LegalDoc {
  slug: LegalDocSlug;
  title: string;
  short: string;
  intro: string;
  sections: { h: string; body: Block[] }[];
}

const controller = `${C.title} (“${C.brand}”, “Şirket”), ${C.address}, MERSİS: ${C.mersis}`;

export const LEGAL_DOCS: LegalDoc[] = [
  {
    slug: "aydinlatma",
    title: "KVKK Aydınlatma Metni",
    short: "Hangi verinizi, neden ve hangi hukuki sebeple işliyoruz; haklarınız neler.",
    intro: `6698 sayılı Kişisel Verilerin Korunması Kanunu’nun (“KVKK”) 10. maddesi uyarınca veri sorumlusu sıfatıyla ${controller}, ${C.brand} platformunu (“Platform”) kullanan alıcı ve satıcı firmaların yetkililerini ve çalışanlarını aşağıdaki konularda bilgilendirir.`,
    sections: [
      {
        h: "1. İşlenen kişisel veriler",
        body: [
          {
            table: {
              head: ["Veri kategorisi", "Örnekler"],
              rows: [
                ["Kimlik", "Ad soyad; şahıs şirketlerinde T.C. kimlik numarası (vergi kimlik numarası yerine)"],
                ["İletişim", "E-posta, telefon, fatura ve teslimat adresi"],
                ["Müşteri işlem", "Sipariş, sepet, teklif talebi, teklif, iade/itiraz kayıtları, değerlendirmeler"],
                ["Finans", "Ödeme tutarları, IBAN (satıcılar), hakediş ve kesinti kayıtları. Kart bilgileri Platform’da tutulmaz, lisanslı ödeme kuruluşunca işlenir."],
                ["Platform içi yazışmalar", "Alıcı ile satıcı arasındaki mesajlar; iletişim bilgisi içeren mesajların maskelenmemiş hâli"],
                ["Görsel ve belge", "Yüklenen ürün fotoğrafları, firma belgeleri, itirazda yüklenen açılış videosu"],
                ["İşlem güvenliği", "Şifrenin geri döndürülemez özeti, oturum ve işlem kayıtları, hata ve erişim kayıtları"],
                ["Yapay zekâ kayıtları", "Yapay zekâ özelliklerine yazdığınız istek, modelin cevabı, süre ve maliyet kaydı"],
              ],
            },
          },
        ],
      },
      {
        h: "2. Amaçlar ve hukuki sebepler",
        body: [
          {
            table: {
              head: ["Amaç", "Hukuki sebep (KVKK md. 5)"],
              rows: [
                ["Üyelik, firma doğrulama, sipariş, ödeme, kargo, iade ve hakediş süreçlerinin yürütülmesi", "Sözleşmenin kurulması ve ifası (5/2-c)"],
                ["Fatura, vergi ve ticari defter yükümlülükleri; yetkili kurumların talepleri", "Kanunlarda öngörülme ve hukuki yükümlülük (5/2-a, 5/2-ç)"],
                ["Dolandırıcılığın, platform dışı ödemeye yönlendirmenin ve kötüye kullanımın önlenmesi; mesajlarda iletişim bilgisinin maskelenmesi", "Meşru menfaat (5/2-f)"],
                ["İtiraz ve uyuşmazlıklarda hakkın tesisi ve korunması", "Bir hakkın tesisi, kullanılması veya korunması (5/2-e)"],
                ["Yapay zekâ özellikleriyle isteğin yurt dışındaki model sağlayıcısına gönderilmesi", "Açık rıza (5/1, md. 9)"],
                ["Ticari yazışmaların satıcı değerlendirmesi ve öneri için analizi", "Açık rıza (5/1)"],
                ["Hesap ele geçirmeye karşı hattın SIM değişikliği ve arama yönlendirme durumunun operatörden sorgulanması", "Meşru menfaat (5/2-f)"],
                ["Vadeli alım limiti için hat bilgilerinin (numara doğrulaması, hat süresi ve türü, hat sahibi eşleşmesi) operatörden sorgulanması", "Açık rıza (5/1)"],
                ["Tanıtım amaçlı ticari elektronik ileti gönderimi", "Açık rıza / 6563 sayılı Kanun kapsamında onay"],
              ],
            },
          },
          "Açık rızaya dayanan işlemler isteğe bağlıdır; vermemeniz üyeliğinizi ve sipariş süreçlerini etkilemez. Rızanızı Hesabım › Gizlilik ve izinler ekranından istediğiniz an geri alabilirsiniz.",
        ],
      },
      {
        h: "3. Kimlere aktarılır",
        body: [
          {
            list: [
              "Alıcı ve satıcı arasında: sipariş için gereken firma unvanı, teslimat adresi ve iletişim bilgisi, yalnızca siparişin karşı tarafına.",
              "Lisanslı ödeme kuruluşu (ödeme, bekletme ve aktarım), anlaşmalı kargo firmaları, e-fatura entegratörü.",
              "Barındırma ve teknik altyapı hizmet sağlayıcıları (Türkiye’de veya hizmet sözleşmesiyle).",
              "Yapay zekâ model sağlayıcısı: yalnızca açık rıza verdiyseniz ve ilgili özelliği kullandığınızda. Sağlayıcı yurt dışındadır (şu an OpenRouter, Inc., ABD üzerinden Meta Muse Glimmer modeli).",
              "Kanunen yetkili kamu kurum ve kuruluşları, talep hâlinde.",
            ],
          },
        ],
      },
      {
        h: "4. Toplama yöntemi",
        body: ["Veriler üyelik, firma doğrulama, sipariş, mesajlaşma, yapay zekâ ve itiraz formları aracılığıyla elektronik ortamda; ödeme ve kargo kayıtları ilgili iş ortaklarından otomatik yollarla toplanır."],
      },
      {
        h: "5. Saklama süreleri",
        body: [
          {
            list: [
              "Sipariş, fatura ve hakediş kayıtları: ilgili mevzuattaki süre boyunca (Vergi Usul Kanunu ve Türk Ticaret Kanunu uyarınca 10 yıl).",
              "Platform içi yazışmalar: üyelik süresince ve sona ermesinden itibaren 2 yıl; uyuşmazlık varsa sonuçlanana kadar.",
              "İşlem güvenliği kayıtları: 2 yıl.",
              "Yapay zekâ kayıtları: 1 yıl.",
              "Süre dolunca veriler silinir, yok edilir ya da anonim hâle getirilir.",
            ],
          },
        ],
      },
      {
        h: "6. Haklarınız (KVKK md. 11)",
        body: [
          {
            list: [
              "Verinizin işlenip işlenmediğini öğrenme ve işlenmişse bilgi isteme,",
              "İşlenme amacını ve amaca uygun kullanılıp kullanılmadığını öğrenme,",
              "Yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri bilme,",
              "Eksik veya yanlış işlenmişse düzeltilmesini, şartları oluşmuşsa silinmesini veya yok edilmesini isteme ve bunların aktarılan kişilere bildirilmesini isteme,",
              "Münhasıran otomatik sistemlerle analiz sonucu aleyhinize bir sonuç çıkmasına itiraz etme,",
              "Kanuna aykırı işleme nedeniyle zarara uğrarsanız zararın giderilmesini talep etme.",
            ],
          },
          `Başvurunuzu ${C.email} adresine, ${C.kep} KEP adresine ya da yazılı olarak ${C.address} adresine iletebilirsiniz. Başvurular en geç 30 gün içinde ücretsiz sonuçlandırılır.`,
        ],
      },
    ],
  },
  {
    slug: "acik-riza",
    title: "Açık Rıza Metni",
    short: "Yapay zekâ ile işleme ve yurt dışına aktarım; yazışmaların analizi; operatör hat bilgileriyle vade limiti. İsteğe bağlı.",
    intro: `Aşağıdaki işlemler yalnızca açık rızanızla yapılır. Her biri ayrı ayrı verilir, hizmetin ön şartı değildir ve Hesabım › Gizlilik ve izinler ekranından her an geri alınabilir. Geri alma, geri aldığınız andan sonraki işlemler için geçerlidir. Veri sorumlusu: ${controller}.`,
    sections: [
      {
        h: "1. Yapay zekâ ile işleme ve yurt dışına aktarım",
        body: [
          "Tedarik Ajanı, yapay zekâ ile talep yazma, satıcı eşleştirme, ürün stüdyosu, katalog aktarma, belge kontrolü ve mesaj cevap önerisi gibi özellikleri kullandığınızda, isteğinizi yanıtlayabilmek için şu veriler model sağlayıcısına gönderilir:",
          { list: ["O an yazdığınız metin ve yüklediğiniz görsel ya da belge,", "İsteğe gerekli katalog bilgileri ve (mesaj önerisinde) ilgili sohbetin son mesajları."] },
          "Model sağlayıcısı yurt dışındadır (şu an OpenRouter, Inc., Amerika Birleşik Devletleri; model: Meta Muse Glimmer). Bu aktarım KVKK’nın 9. maddesi kapsamında açık rızanıza dayanır. Gönderilen veriler sağlayıcıda yalnızca cevabın üretilmesi için işlenir.",
          { note: "Rıza vermezseniz yapay zekâ özellikleri kapalı kalır; platformun geri kalanını kullanmaya devam edersiniz. Bazı ekranlar (talep yazma, eşleştirme) yapay zekâsız kurallı yöntemle çalışır." },
        ],
      },
      {
        h: "2. Ticari yazışmaların analizi",
        body: [
          "Platform içindeki pazarlık ve sipariş yazışmalarınızdan, karşı tarafın anlaşma, teslim, yanıt hızı, pazarlığa açıklık ve platform dışına yönlendirme gibi davranış göstergeleri çıkarılır. Bu göstergeler satıcı karnesinde ve alıcılara sunulan satıcı önerilerinde kullanılır.",
          {
            list: [
              "Yazışma metinleri diğer kullanıcılara gösterilmez; yalnızca toplu göstergeler kullanılır.",
              "Satıcıların sıralaması üyelik paketinden etkilenmez.",
              "Analiz platformun kendi sunucularında, yapay zekâ modeline gönderilmeden kurallı yöntemle yapılır.",
              "Bir sohbetin analizi için her iki tarafın da rızası aranır.",
            ],
          },
          { note: "Rıza vermezseniz yazışmalarınız analize katılmaz ve sohbet ekranındaki risk/öneri kutusu görünmez. Mesajlaşma normal çalışır." },
        ],
      },
      {
        h: "3. Operatör hat bilgileriyle vadeli alım limiti",
        body: [
          "Kredi geçmişi olmayan firmalara daha yüksek başlangıç limiti açabilmek için, firmanızın yetkilisi olarak kayıtlı cep telefonu hattınız mobil operatörünüzden GSMA Open Gateway (CAMARA) arayüzleriyle sorgulanır. Operatörden yalnızca evet/hayır ya da sınıf cevapları alınır:",
          {
            list: [
              "Numara doğrulaması: işlemi yapan cihazın bu numaraya ait olup olmadığı,",
              "Hat süresi ve türü: hattın 1 ya da 3 yıldan uzun süredir aynı abonede olup olmadığı; kurumsal, faturalı ya da ön ödemeli olduğu,",
              "Hat sahibi eşleşmesi: hattın operatör kaydındaki sahibinin adınızla eşleşip eşleşmediği (operatör adı söylemez).",
            ],
          },
          "Konum, arama, mesaj ya da internet kullanım kaydı alınmaz. Sonuç yalnızca vadeli alım limitinin hesabında ve finansman ortağına iletilen limit gerekçesinde kullanılır. Platformda sipariş geçmişiniz oluştukça limit bu geçmişe göre hesaplanır.",
          { note: "Rıza vermezseniz vadeli alım yine açılır; limitiniz yalnızca platformdaki geçmişinize göre hesaplanır. SIM değişikliği ve arama yönlendirme kontrolü, hesabınızı ele geçirilmeye karşı korumak için meşru menfaate dayanarak bu rızadan bağımsız yapılır." },
        ],
      },
    ],
  },
  {
    slug: "uyelik-sozlesmesi",
    title: "Üyelik ve Kullanım Koşulları",
    short: "Platformun rolü, tarafların sorumlulukları, yapay zekâ önerileri ve sıralama.",
    intro: `Bu koşullar ${controller} ile Platform’a üye olan firma arasındadır. Üye olarak bu koşulları kabul etmiş olursunuz.`,
    sections: [
      {
        h: "1. Platformun rolü",
        body: [
          "Platform, alıcı ve satıcı firmaları buluşturan bir elektronik ticaret aracı hizmet sağlayıcıdır (6563 sayılı Kanun). Satış sözleşmesinin tarafı değildir. Ürünün niteliği, teslimi, faturası ve ayıptan doğan sorumluluk satıcıya aittir.",
          "Platform ürün, satıcı veya ödeme için güvence ya da garanti vermez. Ödeme lisanslı ödeme kuruluşu üzerinden yapılır ve alıcının teslim onayından (ya da onay süresinin dolmasından) sonra satıcıya aktarılır; itiraz süreci bu koşullardaki kurallara göre yürür.",
        ],
      },
      {
        h: "2. Üyelik",
        body: [
          {
            list: [
              "Üyelik firmalar içindir; başvuran kişi firmayı temsile yetkili olduğunu beyan eder.",
              "Verilen firma ve vergi bilgileri doğru olmalıdır; doğrulanamayan firmanın üyeliği askıya alınabilir.",
              "Hesap bilgilerinin korunmasından üye sorumludur.",
            ],
          },
        ],
      },
      {
        h: "3. Kurallar",
        body: [
          {
            list: [
              "Platform üzerinden başlayan bir alışverişin ödemesini platform dışına taşımak yasaktır. Mesajlardaki telefon, e-posta ve IBAN gibi bilgiler otomatik maskelenir.",
              "Satıcı; fiyat, stok, kademe ve ürün bilgisini doğru tutmakla yükümlüdür.",
              "Yanıltıcı içerik, sahte değerlendirme ve başkasının fikrî haklarını ihlal eden görsel yüklenemez.",
            ],
          },
        ],
      },
      {
        h: "4. Yapay zekâ önerileri",
        body: [
          "Tedarik Ajanı, satıcı eşleştirme ve diğer yapay zekâ özellikleri bilgi amaçlıdır. Fiyat ve stok platformun fiyat motorundan gelir, model fiyat üretmez; yine de satın alma kararı ve son kontrol kullanıcıya aittir. Yapay zekâ özellikleri açık rızanızla çalışır (bkz. Açık Rıza Metni).",
        ],
      },
      {
        h: "5. Sıralama nasıl belirlenir",
        body: [
          {
            list: [
              "Arama sonuçları: aranan kelimeyle ürün bilgisinin alakası esastır; satıcının üyelik paketi sıralamayı artırabilir.",
              "Satıcı Eşleştir sıralaması: yalnızca satıcıların geçmiş pazarlık ve siparişlerinden çıkan göstergelere ve isteğinizden çıkarılan önceliklere dayanır; üyelik paketi etkilemez.",
            ],
          },
        ],
      },
      {
        h: "6. Ücretler, değişiklik ve fesih",
        body: [
          "Satıcı hizmet bedelleri ve üyelik paketleri Üyelik sayfasında yayımlanır. Koşullar değişirse yürürlükten önce bildirim yapılır. Üye, üyeliğini dilediği zaman kapatabilir; açık siparişler tamamlanana kadar ilgili hükümler geçerli kalır.",
        ],
      },
    ],
  },
  {
    slug: "cerez",
    title: "Çerez Politikası",
    short: "Yalnızca sitenin çalışması için gereken tarayıcı kayıtlarını kullanıyoruz.",
    intro: "Platform reklam, takip veya analitik çerezi kullanmaz. Sitenin çalışması için tarayıcınızın yerel depolamasına aşağıdaki kayıtlar yazılır.",
    sections: [
      {
        h: "Kullandığımız kayıtlar",
        body: [
          {
            table: {
              head: ["Kayıt", "Türü", "Amaç", "Süre"],
              rows: [
                ["Oturum anahtarı", "Zorunlu", "Giriş yaptığınızı hatırlamak", "7 gün ya da çıkış yapana kadar"],
                ["Sepet", "Zorunlu", "Sepetteki ürünleri saklamak", "Siz silene kadar"],
                ["Favoriler", "İşlevsel", "Beğendiğiniz ürünleri bu cihazda hatırlamak; sunucuya gönderilmez", "Siz silene kadar"],
                ["Bildirim tercihi", "Zorunlu", "Bu bilgilendirmeyi kapattığınızı hatırlamak", "Siz silene kadar"],
              ],
            },
          },
          "Zorunlu kayıtlar sitenin çalışması için gereklidir ve rıza gerektirmez. Tarayıcı ayarlarından yerel depolamayı temizleyebilirsiniz; bu durumda oturumunuz kapanır ve sepetiniz boşalır.",
        ],
      },
    ],
  },
  {
    slug: "ticari-ileti",
    title: "Ticari Elektronik İleti Onayı",
    short: "Kampanya ve duyuruların e-posta ve SMS ile gönderilmesi. İsteğe bağlı.",
    intro: `6563 sayılı Elektronik Ticaretin Düzenlenmesi Hakkında Kanun uyarınca, onay vermeniz hâlinde ${C.brand} size kampanya, yeni ürün, satıcı ve özellik duyurularını e-posta ve SMS ile gönderebilir.`,
    sections: [
      {
        h: "Bilmeniz gerekenler",
        body: [
          {
            list: [
              "Onay isteğe bağlıdır; üyeliği etkilemez.",
              "Sipariş, ödeme, kargo ve hesap güvenliği bildirimleri tanıtım iletisi değildir; bu onaydan bağımsız gönderilir.",
              "Onayınızı Hesabım › Gizlilik ve izinler ekranından istediğiniz an geri alabilirsiniz.",
            ],
          },
        ],
      },
    ],
  },
];

export const legalDoc = (slug: string) => LEGAL_DOCS.find((d) => d.slug === slug);
export { LEGAL_VERSION };

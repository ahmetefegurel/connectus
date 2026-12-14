/**
 * KVKK (6698) ve 6563 kapsamındaki metinler ve onay türleri.
 *
 * Aydınlatma bir RIZA değildir: kullanıcının bilgilendirildiğinin kaydıdır. Açık rıza ise belirli bir konuya özgü,
 * bilgilendirmeye dayalı ve özgür iradeyle verilir; hizmetin ön şartı yapılamaz ve her an geri alınabilir.
 * Bu yüzden kayıtta zorunlu olanlar (aydınlatma okundu, üyelik koşulları) ile isteğe bağlı rızalar ayrı tutulur.
 */

/** Metinlerin yürürlük sürümü. Metin değişince artırılır; kayıtlı onaylar hangi sürüme verildiğini saklar. */
export const LEGAL_VERSION = "1.0 · 5 Aralık 2026";

/**
 * Veri sorumlusu bilgileri. Köşeli parantezli alanlar şirketin resmi bilgileriyle doldurulmalıdır;
 * yayına almadan önce tüm metinler hukuk danışmanına onaylatılmalıdır.
 */
export const DATA_CONTROLLER = {
  brand: "Al Götür",
  title: "[Şirket unvanı]",
  address: "[Şirket adresi]",
  mersis: "[MERSİS numarası]",
  kep: "[KEP adresi]",
  email: "[kvkk@alanadi.com.tr]",
};

export const CONSENT_KINDS = ["aydinlatma", "uyelik", "ai_yurtdisi", "sohbet_analizi", "operator_kredi", "ticari_ileti"] as const;
export type ConsentKind = (typeof CONSENT_KINDS)[number];

export interface ConsentInfo {
  kind: ConsentKind;
  /** Kayıtta zorunlu mu (zorunlu olanlar açık rıza değildir, geri alınamaz; üyelik kapatılarak sona erer) */
  required: boolean;
  title: string;
  /** Onay kutusunun yanında görünen kısa metin */
  label: string;
  /** Ayarlar ekranında açıklama */
  detail: string;
  /** Hangi belgede ayrıntılı anlatılıyor */
  doc: LegalDocSlug;
  /** Verilmezse ne olur (dürüst ve kısa) */
  ifNot?: string;
}

export const LEGAL_DOC_SLUGS = ["aydinlatma", "acik-riza", "uyelik-sozlesmesi", "cerez", "ticari-ileti"] as const;
export type LegalDocSlug = (typeof LEGAL_DOC_SLUGS)[number];

export const CONSENTS: Record<ConsentKind, ConsentInfo> = {
  aydinlatma: {
    kind: "aydinlatma",
    required: true,
    title: "KVKK Aydınlatma Metni",
    label: "KVKK Aydınlatma Metni’ni okudum.",
    detail: "Kişisel verilerinizin hangi amaçla, hangi hukuki sebeple işlendiğini ve haklarınızı anlatan metni okuduğunuzun kaydı. Bu bir rıza değildir.",
    doc: "aydinlatma",
  },
  uyelik: {
    kind: "uyelik",
    required: true,
    title: "Üyelik ve Kullanım Koşulları",
    label: "Üyelik ve Kullanım Koşulları’nı kabul ediyorum.",
    detail: "Platformu kullanma koşulları. Üyelik sürdükçe geçerlidir; üyeliğinizi kapatarak sona erdirebilirsiniz.",
    doc: "uyelik-sozlesmesi",
  },
  ai_yurtdisi: {
    kind: "ai_yurtdisi",
    required: false,
    title: "Yapay zekâ ile işleme ve yurt dışına aktarım",
    label: "Yapay zekâ özelliklerini kullandığımda yazdıklarımın ve yüklediğim görsellerin, yurt dışındaki model sağlayıcısına aktarılarak işlenmesine açık rıza veriyorum.",
    detail:
      "Tedarik Ajanı, talep yazma, satıcı eşleştirme, ürün stüdyosu ve mesaj önerisi gibi yapay zekâ özellikleri, isteğinizi yanıtlamak için yazdığınız metni ve görseli yurt dışındaki model sağlayıcısına gönderir.",
    doc: "acik-riza",
    ifNot: "Platformu kullanmaya devam edersiniz; yalnızca yapay zekâ özellikleri kapalı kalır, bazı ekranlar kurallı (yapay zekâsız) çalışır.",
  },
  sohbet_analizi: {
    kind: "sohbet_analizi",
    required: false,
    title: "Ticari yazışmaların analizi",
    label: "Platform içi ticari yazışmalarımın, satıcı değerlendirmesi ve alıcılara öneri sunmak amacıyla analiz edilmesine açık rıza veriyorum.",
    detail:
      "Satıcılarla yaptığınız pazarlık ve sipariş yazışmalarından anlaşma, teslim ve yanıt hızı gibi göstergeler çıkarılır. Satıcı karnesi ve sohbet ekranındaki risk/öneri kutusu bu analizle çalışır. Yazışma metinleri diğer kullanıcılara gösterilmez.",
    doc: "acik-riza",
    ifNot: "Yazışmalarınız satıcı değerlendirmesine katılmaz ve sohbet ekranında risk/öneri kutusu görünmez. Mesajlaşma normal çalışır.",
  },
  operator_kredi: {
    kind: "operator_kredi",
    required: false,
    title: "Operatör hat bilgileriyle vadeli alım limiti",
    label: "Vadeli alım limitimin belirlenmesi için cep telefonu hattımın operatörümden sorgulanmasına (numaranın bu cihaza ait olduğu, hattın ne zamandır kullanıldığı ve türü, hat sahibinin adımla eşleşip eşleşmediği) açık rıza veriyorum.",
    detail:
      "Kredi geçmişi olmayan firmalara daha yüksek başlangıç limiti açabilmek için operatörünüzden yalnızca evet/hayır cevapları alınır: numara doğrulandı mı, hat 1 ya da 3 yıldan uzun süredir aynı abonede mi, hat türü (kurumsal, faturalı, ön ödemeli), hat sahibi adınızla eşleşiyor mu. Konum, arama ya da mesaj kaydı alınmaz.",
    doc: "acik-riza",
    ifNot: "Vadeli alım yine açılır; limitiniz yalnızca platformdaki geçmişinize göre hesaplanır. SIM değişikliği ve arama yönlendirme kontrolü dolandırıcılığı önlemek için bu rızadan bağımsız yapılır.",
  },
  ticari_ileti: {
    kind: "ticari_ileti",
    required: false,
    title: "Ticari elektronik ileti",
    label: "Kampanya, yeni ürün ve satıcı duyurularının e-posta ve SMS ile gönderilmesine onay veriyorum.",
    detail: "6563 sayılı Kanun kapsamında tanıtım iletileri. Sipariş, ödeme ve güvenlik bildirimleri bu onaydan bağımsız gönderilir.",
    doc: "ticari-ileti",
    ifNot: "Tanıtım iletisi almazsınız; sipariş ve hesap bildirimleri gelmeye devam eder.",
  },
};

export const OPTIONAL_CONSENTS = CONSENT_KINDS.filter((k) => !CONSENTS[k].required);

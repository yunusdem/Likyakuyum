import { CompanyService, TodvzTanimDto } from "../services/companyService";
import { CariService, CariLookups } from "../services/cariService";

export interface CerceveSozlesmeMusteriInput {
  cariKartId?: number | null;
  unvan?: string | null;
  adres?: string | null;
  ilce?: string | null;
  il?: string | null;
  telefon?: string | null;
  vergiDairesi?: string | null;
  vergiKimlikNo?: string | null;
  tarih?: string | null;
  companyDefinitions?: TodvzTanimDto | null;
}

export interface CerceveSozlesmeVerisi {
  firmaAdi: string;
  firmaAdres: string;
  firmaIl: string;
  firmaIlce: string;
  firmaTelefon: string;
  firmaEposta: string;
  firmaWeb: string;
  firmaVergiDairesi: string;
  firmaVkn: string;
  firmaMersis: string;
  firmaTicaretSicilNo: string;
  mahkemeIli: string;
  musteriUnvan: string;
  musteriAdres: string;
  musteriTelefon: string;
  musteriVergiDairesi: string;
  musteriVkn: string;
  tarihStr: string;
}

const clean = (v?: string | number | null): string => {
  if (v === null || v === undefined) return "";
  const s = String(v).trim();
  const u = s.toUpperCase();
  if (
    !s ||
    u === "NULL" ||
    u === "UNDEFINED" ||
    u === "NİHAİ TÜKETİCİ" ||
    u === "NIHAI TUKETICI" ||
    u.includes("İSİM BEYAN EDİLMEMİŞTİR") ||
    u.includes("ISIM BEYAN EDILMEMISTIR")
  ) {
    return "";
  }
  return s;
};

const fmtDateTr = (v?: string | null): string => {
  const s = clean(v);
  if (!s) return new Date().toLocaleDateString("tr-TR");
  if (/^\d{2}\.\d{2}\.\d{4}$/.test(s)) return s;
  const iso = s.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split("-");
    return `${d}.${m}.${y}`;
  }
  const dt = new Date(s);
  return !Number.isNaN(dt.getTime()) ? dt.toLocaleDateString("tr-TR") : new Date().toLocaleDateString("tr-TR");
};

const escapeHtml = (v: string): string =>
  String(v || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

let cachedLookups: CariLookups | null = null;

async function getLookupsCached(): Promise<CariLookups | null> {
  if (cachedLookups) return cachedLookups;
  try {
    cachedLookups = await CariService.getLookups();
    return cachedLookups;
  } catch {
    return null;
  }
}

const findLookupName = (list: Array<{ id: number; ad: string }> | undefined, id?: number | null): string => {
  if (!id || !Array.isArray(list)) return "";
  return clean(list.find((x) => Number(x.id) === Number(id))?.ad);
};

export async function resolveCerceveSozlesmeVerisi(
  input: CerceveSozlesmeMusteriInput = {}
): Promise<CerceveSozlesmeVerisi> {
  const [compDef, lookups, cariDetail] = await Promise.all([
    input.companyDefinitions?.FIRMA_ADI
      ? Promise.resolve(input.companyDefinitions)
      : CompanyService.getDefinitions().catch(() => input.companyDefinitions || null),
    getLookupsCached(),
    input.cariKartId && Number(input.cariKartId) > 0
      ? CariService.getCariKartById(Number(input.cariKartId)).catch(() => null)
      : Promise.resolve(null),
  ]);

  const firmaAdi = clean(compDef?.FIRMA_ADI) || "YETKİLİ MÜESSESE A.Ş.";
  const firmaIlce = findLookupName(lookups?.ilceList, compDef?.ILCE_ID) || clean((compDef as any)?.ILCE_ADI);
  const firmaIl = findLookupName(lookups?.ilList, compDef?.IL_ID) || clean((compDef as any)?.IL_ADI);
  const firmaVergiDairesi =
    findLookupName(lookups?.vergiDairesiList, compDef?.VERGI_DAIRESI_ID) ||
    clean((compDef as any)?.VERGI_DAIRESI_ADI);

  const adresRaw = clean(compDef?.ADRES);
  const ilceIl = [firmaIlce, firmaIl].filter(Boolean).join(" / ");
  const firmaAdres = adresRaw
    ? ilceIl && !adresRaw.toLowerCase().includes(firmaIl.toLowerCase())
      ? `${adresRaw} ${ilceIl}`
      : adresRaw
    : ilceIl;

  const cariIlce = clean(cariDetail?.ilce) || findLookupName(lookups?.ilceList, cariDetail?.ilceId) || clean(input.ilce);
  const cariIl = clean(cariDetail?.il) || findLookupName(lookups?.ilList, cariDetail?.ilId) || clean(input.il);
  const cariAdresRaw = clean(cariDetail?.adres) || clean(input.adres);
  const cariIlceIl = [cariIlce, cariIl].filter(Boolean).join(" / ");
  const musteriAdres = cariAdresRaw
    ? cariIlceIl && !cariAdresRaw.toLowerCase().includes(cariIl.toLowerCase())
      ? `${cariAdresRaw} ${cariIlceIl}`
      : cariAdresRaw
    : cariIlceIl;

  const musteriUnvan = clean(cariDetail?.ad) || clean(input.unvan);
  const musteriTelefon = clean(cariDetail?.telefonNo) || clean(cariDetail?.telefon) || clean(input.telefon);
  const musteriVergiDairesi =
    findLookupName(lookups?.vergiDairesiList, cariDetail?.vergiDairesiId) ||
    clean((cariDetail as any)?.vergiDairesiAdi) ||
    clean(input.vergiDairesi);
  const musteriVkn = clean(cariDetail?.vergiKimlikNo) || clean(input.vergiKimlikNo);

  return {
    firmaAdi,
    firmaAdres,
    firmaIl,
    firmaIlce,
    firmaTelefon: clean(compDef?.TELEFON),
    firmaEposta: clean(compDef?.EPOSTA),
    firmaWeb: clean(compDef?.WEB_ADRESI),
    firmaVergiDairesi,
    firmaVkn: clean(compDef?.VERGI_KIMLIK_NO),
    firmaMersis: clean(compDef?.MERSIS_NO),
    firmaTicaretSicilNo: clean(compDef?.TICARET_SICIL_NO),
    mahkemeIli: firmaIl ? `${firmaIl} Mahkemeleri ve İcra Dairelerinin` : "İstanbul Çağlayan Mahkemeleri ve İcra Dairelerinin",
    musteriUnvan,
    musteriAdres,
    musteriTelefon,
    musteriVergiDairesi,
    musteriVkn,
    tarihStr: fmtDateTr(input.tarih),
  };
}

/**
 * A Grubu Yetkili Müessese Yabancı Para Alım – Satım Çerçeve Sözleşmesi (A4 HTML).
 * PDF metni ve boş bırakılan (...) alanları birebir korunur; firma ünvanı ve firma bilgileri Firma Tanımları'ndan gelir.
 */
export function buildCerceveSozlesmeHtml(v: CerceveSozlesmeVerisi): string {
  const F = escapeHtml(v.firmaAdi);
  const titleClean = v.firmaAdi.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40) || "Cerceve_Sozlesme";

  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(titleClean)}_Cerceve_Sozlesmesi_${escapeHtml(v.tarihStr)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 20mm 20mm 20mm 20mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: #ffffff;
      color: #000000;
      font-family: "Calibri", "Segoe UI", Arial, Helvetica, sans-serif;
      font-size: 10.5pt;
      line-height: 1.42;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .doc-wrap {
      width: 210mm;
      max-width: 100%;
      margin: 0 auto;
      padding: 20mm;
    }
    @media print {
      html, body {
        width: 100%;
        margin: 0;
        padding: 0;
      }
      .doc-wrap {
        width: 100%;
        max-width: none;
        margin: 0;
        padding: 0;
      }
    }
    .doc-title {
      text-align: center;
      font-size: 11.5pt;
      font-weight: 700;
      line-height: 1.4;
      margin-bottom: 14px;
      text-transform: uppercase;
      page-break-after: avoid;
      break-after: avoid;
    }
    h3 {
      font-size: 10.5pt;
      font-weight: 700;
      margin: 12px 0 4px 0;
      page-break-after: avoid;
      break-after: avoid;
    }
    strong, b {
      font-weight: 700;
    }
    p {
      margin: 0 0 8px 0;
      text-align: justify;
      orphans: 3;
      widows: 3;
      overflow-wrap: break-word;
      word-wrap: break-word;
    }
    .tanim-p {
      margin: 0 0 5px 0;
      text-align: justify;
      orphans: 3;
      widows: 3;
      overflow-wrap: break-word;
      word-wrap: break-word;
    }
    .dots-line {
      display: block;
      width: 100%;
      max-width: 100%;
      overflow: hidden;
      white-space: nowrap;
      line-height: 1.45;
    }
    .sig-section {
      margin-top: 22px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    table.sig-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 10px;
      font-size: 10pt;
    }
    table.sig-table td {
      width: 50%;
      vertical-align: top;
      padding: 4px 10px 4px 0;
    }
    .sig-hdr {
      font-weight: 700;
      font-size: 10.2pt;
      margin-bottom: 8px;
      text-transform: uppercase;
    }
    .sig-line {
      margin-bottom: 4px;
    }
    .ek-box {
      margin-top: 26px;
      font-size: 10pt;
      line-height: 1.5;
    }
  </style>
</head>
<body>
  <div class="doc-wrap">
    <div class="doc-title">
      ${F}<br/>
      YABANCI PARA ALIM – SATIM ÇERÇEVE SÖZLEŞMESİ
    </div>

    <h3>Taraflar</h3>
    <p>
      Bir taraftan ${F} (kısaca “<strong>${F}</strong>” olarak anılacaktır) ile diğer taraftan;<br/>
      ${v.musteriUnvan ? `<strong>${escapeHtml(v.musteriUnvan)}</strong><br/>` : `<span class="dots-line">.........................................................................................................……………………………………</span>`}
      (kısaca “Müşteri” olarak anılacaktır) arasında, Döviz Alım Satımı için genel esasları belirlemek üzere işbu Alım – Satım Çerçeve Sözleşmesi imzalanmıştır.
    </p>

    <h3>Tanımlar</h3>
    <p class="tanim-p"><strong>Döviz :</strong> İlgili mevzuatta sayılan her türlü yabancı para ile Türk Parasının Kıymetini Koruma Mevzuatı’na uygun olmak kaydıyla alım ve satımı yapılabilen diğer efektif veya kaydi paralardır. (Yeri geldiğinde Döviz yeri geldiğinde efektif olarak kullanılacaktır)</p>
    <p class="tanim-p"><strong>Alım Beyanı :</strong> Müşteri'nin, ${F}'den Döviz satın alma arzusunu açık seçik ifade eden ve ${F}’de veya ${F}’e her türlü teknolojik vasıtalarla yaptığı beyanlardır.</p>
    <p class="tanim-p"><strong>Satım Beyanı :</strong> Müşteri'nin, ${F}'e Döviz satma arzusunu açık seçik ifade eden ve ${F}’de veya ${F} her türlü teknolojik vasıtalarla yaptığı beyanlardır.</p>
    <p class="tanim-p"><strong>DAB :</strong> Döviz alım işlemi sonucunda kesilen Döviz Alım Belgesi’dir.</p>
    <p class="tanim-p"><strong>DSB :</strong> Döviz satım işlemi sonucunda kesilen Döviz Satım Belgesi’dir.</p>
    <p class="tanim-p"><strong>Müşteri Numarası :</strong> ${F} Çerçeve Sözleşme yaptığı her bir müşterisine verilen numaradır.</p>
    <p class="tanim-p"><strong>İşlem Numarası :</strong> ${F} transfer gerçekleştirebilen kuruluşlar aracılığıyla yaptığı transferler yoluyla gerçekleştirilen her bir yabancı para alım satım işlemine özel verilen numaradır.</p>
    <p class="tanim-p"><strong>Transfer Gerçekleştirebilen Kuruluşlar:</strong> Bankalar, elektronik para kuruluşu ve ödeme kuruluşlarının ${F} ve şubeleri ile elektronik para kuruluşu ve ödeme kuruluşlarının temsilcisi olan yetkili müesseselerdir.</p>
    <p class="tanim-p"><strong>Banka Kartı :</strong> Doğrudan kart hamilinin mevduat hesabına bağlı olan, hesaba şifre aracılığıyla ulaşılarak mal ve hizmet alma, para çekme ve sunulan diğer bankacılık hizmetlerini yerine getirmek amacıyla banka müşterilerine verilen karttır.</p>
    <p class="tanim-p"><strong>Ön Ödemeli Kart :</strong> Bir banka hesabına bağlı olmaksızın, kişisel bilgi vermeden ve form doldurmadan karta aktarılmış para tutarı kadar mal ve hizmet alma veya para çekme amacıyla verilen karttır.</p>

    <h3>Madde 1. Konu</h3>
    <p>
      İşbu Sözleşme; ${F} 2018-32/45 Türk Parası Kıymetini Koruma Hakkında 32 Sayılı Karara İlişkin Tebliğ çerçevesinde Müşteri ile mevzuata uygun şekilde her türlü tasarruflarda bulunmasına ilişkin işlemlerle ilgili şartları düzenler.
    </p>

    <h3>Madde 2. Döviz Alım ve Satımına İlişkin Genel Esaslar</h3>
    <p>
      <strong>2.1.</strong> Müşteri’ye, “2018-32/45 Türk Parası Kıymetini Koruma Hakkında 32 Sayılı Karara İlişkin Tebliğ” uyarınca özel bir Müşteri Numarası verilir. Ayrıca, Müşteri ile ${F} transfer gerçekleştirebilen kuruluşlar aracılığıyla yaptıkları transferler yoluyla gerçekleştirilen her bir yabancı para alım satım işlemine özel bir İşlem Numarası verilir. Söz konusu İşlem Numarası ${F}’in transfer gerçekleştirebilen kuruluşlara verdiği transfer talimatlarında ve işlemler sonucunda kesilen DAB ve DSB’lerde belirtilir. ${F}, Müşteri ile yapacağı işlemlerin takibini ve yapılan işlemlere ilişkin transfer gerçekleştirebilen kuruluşlarla yapacağı mutabakatı bu İşlem Numarası ile gerçekleştirir.
    </p>
    <p>
      <strong>2.2.</strong> ${F}, Müşteri’nin almak istediği Döviz tutarının tamamının aynı gün içinde ödenmesini, satmak istediği Döviz karşılığının da kendisine aynı gün içinde teslim edilmesini ön şart olarak isteyebilir. ${F}’in herhangi bir ön şart ileri sürmeksizin Müşteri’nin sattığını beyan ettiği Döviz bedelini Müşteri hesabına peşin olarak ödemesine veya Müşteri’ye müessesede teslim etmesine rağmen, Müşteri’nin ${F}’e sattığını beyan ettiği Döviz’i aynı işlem günü içinde ${F}’e teslim etmemesi, göndermemesi halinde Müşteri herhangi bir ihtara veya hüküm istihsaline gerek olmaksızın kendiliğinden temerrüde düşmüş sayılır ve ${F}’e olan borçlarına TCMB avans işlemlerinde uygulanan faiz hadleri üzerinden faiz işletileceğini ve Müşteri, işlem bedelini ve temerrüt faizlerini ve ${F}’in uğramış olduğu her türlü zararı derhal tazmin etmekle yükümlüdür.
    </p>
    <p>
      <strong>2.3.</strong> Müşteri, ${F}’e kaydi yabancı para alım satım işlemlerini banka kartı veya ön ödemeli kartlar aracılığıyla gerçekleştirme talebinde bulunabilir. Ancak ${F}, Müşteri’nin bu talebini kısmen veya tamamen gerçekleştirmeme hakkına sahiptir. Ayrıca Müşteri, ön ödemeli kartlar aracılığıyla gerçekleştirmek istediği işlemlerin miktarının 10 bin ABD dolarını hiçbir şekilde geçmeyeceğini, buna ilişkin ${F}’e hiçbir suretle yanıltıcı bilgi ve belge vermeyeceğini kabul ve taahhüt eder. ${F}’in bu kapsamda uymakla yükümlü olduğu kurallara uygun hareket etmesi için gerekli özeni göstermek Müşteri’nin sorumluluğundadır.
    </p>
    <p>
      <strong>2.4.</strong> Müşteri’nin, her türlü teknolojik vasıtalarla bulunduğu beyanlar sebebiyle Döviz’lerin mukabil alım bedellerini işlem anında henüz göndermediği durumlarda, en geç işlem saatini takip eden 2 saat içerisinde ${F}’e alım bedellerini teslim etmek zorundadır. Aksi takdirde ${F}, dilediği anda söz konusu bedelleri talep etme hak ve yetkisine sahiptir. Müşteri’den satın alınan Döviz’lerin veya Müşteri’ye satılan Döviz’lerin bedelleri Müşteri tarafından işlem saatini takip eden 2 saat içinde veya Alım veya Satım beyanı sırasında teknolojik vasıtalar aracılığıyla belirttiği takas günü ve saatinde ${F}’e teslim edilmemiş olması durumunda, ${F} de mezkur Döviz’i sattığı ya da satın aldığı üçüncü şahıslara karşı temerrüde düşme riski altına girmektedir. Bu sebeple ${F} herhangi bir bildirim ve ihbara gerek olmaksızın bu Döviz’leri satın alarak fiziken teslim ya da bedellerini ödemek suretiyle üçüncü şahıslara karşı yükümlülüklerini yerine getirebilir. Bu durumda oluşacak her türlü zarar ve masraf, arbitraj tutarları veya ödenen faizler Müşteri’ye aittir. Müşteri bununla birlikte, alım veya satımın gerçekleştirildiğine dair kendisine teknolojik vasıtalar ile yapılan bildirimin geçerli olacağını, bunun taraflar arasında kararlaştırılmış geçerli bir anlaşma olduğunu ve bu maddenin uygulanması nedeniyle ${F}’e herhangi bir sorumluluk yüklenemeyeceğini kabul ve beyan eder.
    </p>
    <p>
      <strong>2.5.</strong> ${F}, Müşteri’nin almayı veya satmayı dilediği Dövizlerin miktarlarını kısmen veya tamamen gerçekleştirme taahhüdü altına girmez. Müşteri’nin dilediği fiyattan piyasada Döviz olması ${F}’in de bu fiyattan Döviz satmasını gerektirmez. ${F}, kendi ihtiyaç ve pozisyonlarına göre Müşteri’nin talebini yerine getirip getirmemekte serbesttir ve Müşteri’nin taleplerini hiçbir sebep göstermeksizin kabul etmeme ve Müşteri’ye Döviz satmama veya Müşteri’den satın almama hak ve yetkisine tartışmasız, kayıtsız ve şartsız sahiptir.
    </p>
    <p>
      <strong>2.6.</strong> ${F}, Müşteri’nin alım ya da satımını yaptığı yabancı parayı veya karşılığı Türk Lirası’nı eksiksiz olarak Müşteri nezdine geçmesinden sorumludur. Ancak, transfer gerçekleştirebilen kuruluşlardan kaynaklanan teknik sıkıntılardan dolayı tutarların müşteri nezdine geçmemesi durumunda ilgili bankadan tevsik edici yazı alınması halinde ${F}’in sorumluluğu bulunmamaktadır. Müşteri’nin aksini iddia etmesi halinde, ispat yükü aittir. ${F}'e bir sorumluluğun yükletileceği durumlarda, ${F}, ancak Müşteri'nin kendisine, doğrudan doğruya uğradığı gerçek zararlardan sorumlu tutulabilir.
    </p>
    <p>
      ${F}, mahrum kalınan kârdan, kur değişimlerinden, dolaylı zararlardan, manevi zararlardan ya da üçüncü kişilerin neden olduğu zararlardan sorumlu değildir.
    </p>
    <p>
      <strong>2.7.</strong> Müşteri, ${F} nezdinde oluşan geçici nitelikteki nakitlerini, dövizlerini kendisi bizzat ya da yetkilendirdiği bir kişi aracılığıyla teslim almak yükümlülüğündedir. Müşteri bu nakitlerinin, dövizlerinin hangi banka hesabına gönderilmesini istiyorsa o hesaba ait bilgileri eksiksiz olarak ${F}’e, işlem ile aynı anda bildirmek zorundadır. Müşteri ${F}’e, böyle bir bildirimde bulunmadığı taktirde, ${F} Müşteri’nin, nezdinde oluşan geçici nitelikteki nakitlerinin, dövizlerinin ne kadar süreyle kaldığına bakılmaksızın herhangi bir şekilde faiz işletilmez ve nemalandırılmaz.
    </p>
    <p>
      <strong>2.8.</strong> Müşteri, ${F}’in mevzuata uygun olarak kamera ve görüntü sistemi olduğunu bilir ve bunun gerektirdiği gibi davranmayı, hiçbir şekilde ${F} çalışanlarına, ${F}’in esas sözleşmesinde belirtilen faaliyet konusu dışında ve mevzuat gereği olan yükümlülüklerine aykırı davranmasını teklif dahi etmeyeceğini kabul ve taahhüt eder. Döviz alım ya da satımı nedeniyle ${F} uhdesinde oluşan Müşteri’ye ait geçici nitelikteki nakitlerin dışında, Müşteri nakit para teslimi talebinde bulunamaz ve bu nakitler Müşterilerin rızaları ve talepleri dahilinde dahi olsa nemalandırılmaz. ${F}’in her nasılsa herhangi bir çalışanı ya da görevlisi dahi bu şekilde nakit kabul ettiği takdirde, ${F}’nin bu şekildeki nakit kabul edilmesine rızası ve bilgisi olmadığı kabul edilir. ${F}’in adam çalıştıranın sorumluluğu kapsamındaki yasal sorumlulukları saklı kalmak kaydıyla Müşteri, ${F}’in Döviz alım ya da satımı haricinde nakit kabul etmeyeceğini bildiğini işbu hükümle beyan etmiştir. Müşteri, kambiyo ve ilgili diğer mevzuata, ${F} iç yönergeleri ile politikalarına ve iç kontrol sistemine uygun olarak işlemlerini gerçekleştirmesi ve bu kapsamda gerekli şartları taşıması gerektiğini, buna aykırı işlem gerçekleştirmek istediğinde ${F}’in bu işlemi gerçekleştirmeyeceğini bilir ve kabul eder.
    </p>
    <p>
      <strong>2.9.</strong> Müşteri ${F}’e telefonla veya teknolojik araçlarla ulaştığında, ${F}’in o anda uyguladığı alım veya satım fiyatından Müşteri’nin alım veya satım yapmaması halinde Müşteri alım veya satım yapmamış kabul edilir. ${F}’in imza yetkilileri tarafından imza edilerek Müşteri’ye verilmiş bir belge olmadığı sürece veya ${F} uhdesindeki teknolojik araçlara ilişkin kayıtlardan veya ses kayıtlarından ${F} görevlisinin Müşteri adına alım ya da satımı gerçekleştirdiğinin açıkça anlaşılmadığı durumlarda Müşteri adına alım veya satım yapılmamış kabul edilir.
    </p>
    <p>
      Müşteri'nin ${F}’i telefonla arayarak veya teknolojik vasıtalarla aldığı Döviz fiyatları ile işlem yapmak istememesi ve kendisi için uygun gördüğü bir fiyatı ${F}’e beyan etmesi ve bir müddet sonra ${F} nezdinde bu fiyatlardan işlem yapılmaya başlanması halinde, Müşteri kendisi için de alım veya satım yapılacağı yönünde bir beklentiye giremez ve böyle bir alım veya satım yapılmadığı için ${F}’den hiçbir talepte bulunamaz. Bu yönde ${F} çalışanlarının kabule ilişkin beyanları dahi olsa bu beyanlara itibar edilmez ve Müşteri adına alım veya satım yapılmamasından dolayı ${F} hiçbir şekilde sorumlu tutulamaz. Ses kayıtlarında veya teknolojik kayıtlarda ya da işbu Sözleşme’ye aykırı şekilde Müşteri’nin kendi kaydettiği konuşmalarda da Müşteri’nin kendisi için uygun gördüğü bir fiyatı ${F}’e beyan etmesinin hiçbir hükmü ve hukuki sonucu yoktur. ${F}, hiçbir Müşteri için fiyat takibi yapmakla, portföy yönetmekle, yatırım danışmanlığı yapmakla yükümlü değildir bu faaliyetlerde bulunma yetkisi ve isteği de yoktur. Bu konuda hiçbir Müşteri ${F}’e karşı sorumluluk iddiasında bulunamaz.
    </p>
    <p>
      Müşteri, ${F}’i telefonla aradığında ${F}’in o anda açıkladığı alım veya satım fiyatından alım veya satım yapılması konusunda beyanda bulunması yeterli olup, kendisine bildirilen fiyatın Müşteri’yi bağlaması için ayrıca fiyatı tekrarlaması gerekmez. Kendisine açıklanan fiyattan alım veya satım yapılmasını sözlü olarak onaylaması, alım veya satımın gerçekleşmesi için yeterlidir. Müşteri’ye yapılmayan alım ve satımlar nedeniyle ${F}'e hiçbir sorumluluk yüklenemez.
    </p>
    <p>
      <strong>2.10.</strong> Müşteri, ${F} her türlü teknolojik vasıtalarla yapacağı bütün alım veya satım beyanlarını açık ve tereddüte yer vermeyecek şekilde yapmakla yükümlüdür. ${F}, kendine münhasır takdir ve anlayışına göre, Müşteri'nin açık olmayan ya da tereddüte yer veren beyanlarını yerine getirmekle yükümlü değildir. Müşteri'nin beyanlarının ${F} tarafından açık bir şekilde alım veya satım anlamında değerlendirilmemesinin sorumluluğu ve sonuçları münhasıran Müşteri'ye aittir. Müşteri ile farklı teknolojik vasıtaların kullanılması sebebiyle oluşan tereddütlerin ortadan kaldırılması için yapılacak sair görüşmeler anında meydana gelen fiyat değişimlerinden kaynaklanacak fark veya zararlar ${F}’in sorumluluğunda değildir. Teknolojik vasıtaların kullanılmasından ve özellikle iletişim sırasındaki kesilmelerden, düşme, gecikme, hata, yanlış anlama, anlamı saptırma ya da çift (veya daha fazla) beyandan ileri gelen tüm zararlardan ve bunların sonuçlarından ${F} sorumlu değildir.
    </p>
    <p>
      ${F}, isterse Müşteri'nin her türlü teknolojik vasıtalarla yapacağı alım veya satıma ait beyanlarını, ayrıca yetkili ıslak imzaları veya elektronik imzaları taşıyan bir yazı ile teyid edilmesini isteyebilir. Aksi takdirde Müşteri'nin işbu teknolojik vasıtalarla yapacağı alım veya satıma ait beyanlarını geçersiz saymakta ve işlem yapmamakta serbesttir; şu kadar ki ${F}, bu şekilde yazıyla teyid edilmemiş olan teknolojik vasıtalarla yapılan alım veya satıma ait beyanları, münhasıran kendi takdir ve anlayışına göre yerine getirmekte serbest olup, bu nedenle hiçbir şekilde sorumlu tutulamaz. ${F}'in teknolojik vasıtalarla Müşteri'den aldığı alım veya satım beyanları hakkında, ${F}'in defter, kayıt ve belgeleri ile mevcut olması durumunda ${F}’in teknolojik vasıtalarına ilişkin kayıtları, Hukuk Muhakemeleri Kanunu'nun 193. maddesine göre kesin delil niteliğindedir. Müşteri’nin herhangi bir teknolojik vasıta ile bildireceği alım veya satım beyanlarında ${F} kimlik tespiti yapmak zorunda değildir. Bu kayıtlardaki müstenidatın doğruluğu Müşteri tarafından şimdiden kabul edilmiştir.
    </p>
    <p>
      Telefondaki alım ya da satım beyanlarında Müşteri, yalnız yetkililer tarafından ${F}'in aranmasını temin etmekle yükümlü olup ${F}'e bu hususta mesuliyet yüklenemez. Telefonda bildirilen alım ya da satım beyanlarının sonradan yazılı hale dönüştürüldüğü durumlarda telefondaki beyan ile yazılı beyan arasında bir fark olması halinde telefondaki beyanın geçerliliği Müşteri tarafından gayri kabili rücu olarak kabul edilmiştir.
    </p>
    <p>
      <strong>2.11.</strong> Müşteri'nin herhangi bir beyanının yerine getirilip getirilmediği konusunda talep ve şikayetleri (Müşteri beyanlarının ${F} nezdindeki kayıtlar ile desteklenmiş olması kaydıyla), ${F}'in göndereceği ve yapacağı herhangi bir bildirime, hesap özetine karşı yapılacak Müşteri itirazları ya da düzeltme talepleri, bunların kendisine teslim ve tebliğ edilmiş sayıldığı tarihten itibaren en geç 8 gün içinde yapılmalıdır. Aksi takdirde kendisine gönderilen hesap özeti veya benzeri bildirimlerde yer alan bilgi, işlem ve muhteviyatın doğruluğunu kabul etmiş sayılır ve bu şekilde itiraz edilmeyerek kesinlik kazanan hesap özeti Hukuk Muhakemeleri Kanunu'nun 193. maddesine göre aksi ileri sürülemeyecek kesin delil teşkil eder.
    </p>
    <p>
      <strong>2.12.</strong> ${F} dilediği anda ve tek taraflı olarak Döviz alım satım birim fiyatlarını değiştirebilir ve söz konusu değişikliğin hangi tarihten itibaren geçerlilik kazanacağına serbestçe karar verebilir. ${F}’in herhangi bir mecrada yayınladığı ile telefonda açıkladığı birim fiyatlar arasında farklılıklar olması halinde, telefonda açıklanan fiyatlar geçerlidir.
    </p>
    <p>
      <strong>2.13.</strong> ${F}, Müşteri bilgilerinin güvenliğine ve gizliliğine dair gerekli tedbirleri almaktadır. Ancak ${F}’in kusuruyla sebep olmadığı durumlarda müşteriye karşı herhangi bir sorumluluğu bulunmamaktadır. Müşteri ${F} ile sözlü olarak gerçekleştirdiği tüm iş ve işlemlerde ${F}’in işbu Sözleşmede yazılı telefonlarını arayacağını, bu telefonlardaki görüşmelerin kayıt altına alındığını ve sesinin kayda alınmasının kendi işlem güvenliği için yapıldığını bildiğini ve sesinin kayda alınmasına peşinen muvafakat ettiğini, ${F}’in sabit hatları yerine ${F} çalışanlarının cep telefonlarını arayarak gerçekleştireceği işlemlerden dolayı uğrayabileceği her türlü zararın kendisine ait olacağını, bu konuda ${F}’e karşı hiçbir talep ve iddiada bulunma hakkının bulunmadığını, çalışanların cep telefonunu arayarak gerçekleştirilen işlemlerin taşıyacağı risklerin tamamını peşinen kabul ettiğini, ${F} ile arasındaki konuşmaların ${F} ses kayıt sistemi dışında Müşteri tarafından kayda alınmasına ${F}’in muvafakatinin olmadığını ve bu şekilde yapacağı ses kayıtlarının yasadışı olduğunu bildiğini beyan ve taahhüt eder.
    </p>
    <p>
      <strong>2.14.</strong> Müşteri, ${F} tarafından kendisinden mevzuata veya ${F} uygulamalarına istinaden istenen her türlü bilgi ve belgeleri ${F}’e tevdii etmekle yükümlüdür. ${F}, kendisinden istenen bilgi ve belgeleri teslim etmeyen Müşteri’nin alım-satım taleplerini yerine getirmek zorunda değildir. Ayrıca Müşteri, bilgi ve belgelerinde meydana gelen değişiklikleri, değişikliğin gerçekleştiği tarihten itibaren en geç 3 gün içinde ${F}’e bildirmekle mükelleftir. Aksi takdirde Müşteri, ${F}’in uğrayacağı her türlü zararı karşılamakla yükümlüdür. İşbu Sözleşme ekinde Müşteri’nin ${F}’e teslim etmesi gereken belgelere yer verilmiştir. Müşteri bu bilgi ve belgeleri eksiksiz olarak temin edecektir.
    </p>
    <p>
      <strong>2.15.</strong> Müşteri şimdiden, ${F} uhdesinde duran geçici nitelikteki TL ya da efektif nakitleri henüz teslim almadan aynı gün içerisinde yeniden alım-satım işlemlerine konu etmesi halinde, ${F}’e vereceği sözlü beyanlarının işlemleri gerçekleştirmek için yeterli olduğunu, ayrıca yazılı, ıslak imzalı bir beyana ihtiyaç bulunmadığını, Müşteri’nin telefonda, kendisine bildirilen fiyattan Döviz satın aldığı veya sattığına yönelik veya bu anlama gelen beyanlarının ${F} ile arasındaki alım-satım’ın hukuken ve ticari olarak gerçekleşmesi için yeterli olduğunu, ancak ${F} tarafından gerçekleştirilememiş işlemlerden dolayı ${F}’in hiçbir şekilde sorumluluğunun olmayacağını, ${F}’den munzam zararlar dahil herhangi bir zarar ziyan talebinde bulunulamayacağını, telefon kayıtlarının hakkında Hukuk Muhakemeleri Kanunu'nun 193. maddesine göre kesin delil niteliğinde olduğunu ancak bu telefon kayıtlarına dayanarak da gerçekleşmeyen işlemler nedeniyle ${F}’den talepte bulunamayacağını kabul, beyan ve taahhüt eder. Bu işlemler hakkında Borçlar Kanunu’nun vekalet hükümleri uygulanır.
    </p>

    <h3>Madde 3. Tarafların Tebligat Adresi</h3>
    <p>
      Tarafların tebligat adresleri aşağıda belirtilmiş olup, değişiklik noter vasıtasıyla karşı tarafa bildirilmediği sürece bu adrese yapılan tebligatlar geçerli sayılacaktır. ${F}’in bildirimleri Müşterinin bu Sözleşme’de yazılı adresine gönderilmekle geçerli şekilde kendisine ulaşmış sayılır.
    </p>

    <h3>Madde 4. Müşteri’nin Temsili</h3>
    <p>
      İmza örnekleri ve yetki belgeleri verilmek suretiyle tasarrufa yetkili oldukları Müşteri tarafından bildirilen kimseler veya Müşteri’nin vekilleri, ${F}'e karşı tasarrufta ve diğer işlemlerde yetkili sayılacaklardır. Müşteri tarafından yazılı olarak ve yasal belgeleri ile birlikte bu kimselerin tasarruf yetkisinde yapılan değişiklikler ve vekaletin herhangi bir sebeple sona ermesi bildirilinceye kadar ${F}’e karşı hüküm ifade etmeyecektir. Keza yazılı bildirim olmadıkça, Türkiye Ticaret Sicili Gazetesi’nde veya herhangi bir yayın organında yapılabilecek bir ilan ${F}’i bağlamayacaktır. Genel vekaletnamelere, özel olarak bir yetki daraltımı yer almış olmadıkça, vekillerin ${F} ile olan tüm ilişkilerinde Müşteri’yi temsile yetkili oldukları kabul edilir. Genel ya da hususi vekaletnamelerin noterden düzenlenme zarureti bulunmamaktadır. Müşteri’nin imzasının sıhhat ve geçerliliğinden Müşteri sorumludur. Bu sebeple Müşteri bir yandan ${F} ile işlem gerçekleştirirken diğer yandan ileride doğacak bir ihtilafta yetkilendirdiği kişiler hakkında düzenlediği beyan olunan temsil belgelerindeki imzasının kendisine ait olmadığı şeklindeki savunmalara dayanamaz. Müşteri, en az 6 aylık dönemlerde ${F}’deki temsil ve/veya yetkilendirme belgelerinin geçerliliğini kontrol etmek, sormak ve görmek zorundadır.
    </p>
    <p>
      ${F}, Müşteri'nin ve onun yetkili temsilcilerinin kimliğini, kendisine verilmiş bulunan imza örneklerini, sözü geçenlerin ${F} 'de doldurulan belgelerin üzerine atacakları imzalarla karşılaştırmak suretiyle denetler ve inceler. ${F} imza karşılaştırılmasını makul bir dikkatle yapacak ve ilk bakışta anlaşılamayacak olan imza benzerliklerinin sonuçlarından sorumlu tutulmayacaktır. ${F} kendisine ibraz edilen yetkilendirmenin ve diğer yetki belgelerinin sahteliğinden sorumlu tutulamayacak olup ${F} kendisine ibraz edilen bu gibi belgelerin gerçeğe uygunluğunu incelemek ve araştırmakla yükümlü değildir. İşbu Sözleşme ekinde gerek Müşteri tarafından gerekse ${F} tarafından imza edilecek yetki belgeleri yer almaktadır.
    </p>

    <h3>Madde 5. Ehliyetsizlik Hali</h3>
    <p>
      Müşteri'nin ya da Müşteri adına hareket eden bir üçüncü kişinin ehliyetsizliğinden doğan bütün sonuçlar Müşteri'ye aittir. Ehliyetsizlikle ilgili hususlar ${F} 'e yazılı olarak ulaştırılmış olmadıkça ${F} 'e bu yüzden hiçbir sorumluluk yüklenemez. Özellikle ehliyetsizliğin ilan edilmiş ya da ticaret sicil gazetesinde yayınlanmış olması ${F} 'i, özel yazılı bildirim olmadıkça, bağlamayacaktır. ${F} anılan özel yazılı bildirim bulunmadıkça Müşteri'yi ya da onun tarafından yetkilendirilmiş kişileri tam ehliyetli ve her türlü tasarruf yetkisini haiz saymaya yetkili olup bu yüzden sorumlu tutulamaz.
    </p>

    <h3>Madde 6. Çalışma Günleri</h3>
    <p>
      Müşteri, ${F} 'in ulusal bayram, hafta tatili ve genel tatil günlerinde kapalı olacağını ve ${F} 'le olan ilişkilerde bu günlerin iş günü sayılmayacağını kabul eder. ${F} günlük çalışma saatlerini dilediği şekilde tespite yetkili ve mezundur. ${F}’in kendi insiyatifi ile aldığı herhangi bir kararla ve/veya zorunlu nedenlerle veya grev ve/veya lokavt uygulamaları ve/veya buna benzer durumlardan ötürü ${F} 'in kapalı olmasını ve bu yüzden herhangi bir talepte bulunmamayı Müşteri kabul eder. Müşteri, ${F} 'in kapalı olduğu bu gibi günlerin ${F} tarafından İş Günü sayılmamasını şimdiden kabul eder.
    </p>

    <h3>Madde 7. Süre</h3>
    <p>
      İşlemlerde uygulanacak genel esasları belirten işbu çerçeve anlaşması, süresiz olarak imzalanmıştır. Taraflar herhangi bir zamanda kendi takdir ve isteklerine göre iş ilişkilerini derhal kesebilirler.
    </p>

    <h3>Madde 8. Çalışma Esaslarını ve Sözleşme Şartlarını Değiştirme Yetkisi</h3>
    <p>
      ${F} işbu Sözleşme’ye rağmen, Döviz alım satım işleyişlerini, şart ve hükümlerini herhangi bir zamanda yeniden belirlemek, mevzuattaki değişiklikler doğrultusunda değiştirmek hakkına sahiptir. ${F} bu değişiklikleri Müşteri'ye bir yazıyla bildirir. Müşteri bu değişiklikleri uygun görmediği takdirde, değişiklik bildirimlerini aldığı tarihten itibaren 7 gün içinde işbu sözleşmeyi feshetmekte serbesttir. Aksi takdirde değişiklikleri kabul etmiş sayılır ve Taraflar arasındaki çalışma esasları bildirilen değişikliklere göre yürütülmeye başlanır. Müşteri mevzuatta uygulanması zorunlu bir değişiklik yapıldığı takdirde, işbu çerçeve sözleşmenin ilgili Bakanlığın yeni düzenlemeleri uyarınca kendisine herhangi bir bildirimde bulunmaya gerek olmaksızın değişebileceğini ve söz konusu değişikliklerin kendisine uygulanabileceğini beyan, kabul ve taahhüt eder.
    </p>

    <h3>Madde 9. İhtilafların Halli</h3>
    <p>
      Bu sözleşmeden doğacak her türlü anlaşmazlıkların çözümünde, ${escapeHtml(v.mahkemeIli)} yetkisini taraflar kabul eder. ${escapeHtml(v.tarihStr || ".../.../20..")}
    </p>

    <div class="sig-section">
      <table class="sig-table">
        <tr>
          <td>
            <div class="sig-hdr">MÜŞTERİ</div>
            <div class="sig-line"><strong>Ad/Soyad (Unvan):</strong> ${escapeHtml(v.musteriUnvan)}</div>
            <div class="sig-line">Adres : ${escapeHtml(v.musteriAdres)}</div>
            <div class="sig-line" style="margin-top:10px;">Vergi Dairesi : ${escapeHtml(v.musteriVergiDairesi)}</div>
            <div class="sig-line">VergiNo : ${escapeHtml(v.musteriVkn)}</div>
            <div class="sig-line">Kaşe/İmza</div>
          </td>
          <td style="text-align:center;">
            <div class="sig-hdr">${F}</div>
            ${v.firmaAdres ? `<div class="sig-line" style="font-size:9pt;">${escapeHtml(v.firmaAdres)}</div>` : ""}
            ${v.firmaTelefon ? `<div class="sig-line" style="font-size:9pt;">Tel: ${escapeHtml(v.firmaTelefon)}</div>` : ""}
            ${v.firmaVergiDairesi || v.firmaVkn ? `<div class="sig-line" style="font-size:9pt;">${escapeHtml([v.firmaVergiDairesi, v.firmaVkn].filter(Boolean).join(" / "))}</div>` : ""}
            <div class="sig-line" style="margin-top:8px;">Kaşe / İmza</div>
          </td>
        </tr>
      </table>

      <div class="ek-box">
        <div><strong>Sözleşme Eki :</strong></div>
        <div>${F} KYC (MÜŞTERİNİ TANI) FORMU</div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

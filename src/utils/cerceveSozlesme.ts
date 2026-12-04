import { CompanyService, TodvzTanimDto } from "../services/companyService";
import { CariService, CariLookups } from "../services/cariService";

export interface CerceveSozlesmeMusteriInput {
  cariKartId?: number | null;
  cariKodu?: string | null;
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
  musteriCariKodu: string;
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

  const musteriCariKodu = clean(cariDetail?.kod) || clean(input.cariKodu);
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
    musteriCariKodu,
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
    .annex-page {
      page-break-before: always;
      break-before: page;
      margin-top: 28px;
      padding-top: 16px;
      border-top: 1px dashed #cbd5e1;
    }
    @media print {
      .annex-page {
        margin-top: 0;
        padding-top: 0;
        border-top: none;
      }
    }
    .annex-code {
      font-size: 10.5pt;
      font-weight: 700;
      text-align: center;
      margin-bottom: 4px;
      text-transform: uppercase;
    }
    .annex-title {
      font-size: 11pt;
      font-weight: 700;
      text-align: center;
      margin-bottom: 14px;
      line-height: 1.4;
    }
    table.auth-table {
      width: 100%;
      border-collapse: collapse;
      margin: 14px 0 16px 0;
      font-size: 9pt;
    }
    table.auth-table th,
    table.auth-table td {
      border: 1px solid #334155;
      padding: 6px 6px;
      vertical-align: middle;
    }
    table.auth-table th {
      background-color: #f1f5f9;
      font-weight: 700;
      text-align: center;
      font-size: 8.5pt;
    }
    table.auth-table tbody td {
      height: 36px;
    }
    table.auth-table td.col-no {
      width: 34px;
      text-align: center;
      font-weight: 700;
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
            <div class="sig-line"><strong>Cari Kodu:</strong> ${escapeHtml(v.musteriCariKodu)}</div>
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

    <!-- EK 1: BEYAN (Yeni Sayfa) -->
    <div class="annex-page">
      <div class="annex-code">EK 1</div>
      <div class="annex-title">BEYAN</div>

      <p>
        Müşteri/Hak Sahibi, <strong>${F}</strong>’ye teslim edilecek malların hak sahibi olduğunu veya hak sahibi değilse, bu malların hak sahibinin ……………………………………………………………………………… (adı/unvanı, adresi, ülkesi/uyruğu) olduğunu; Bankalarda ve şirketlerinde tutulan fonların doğrudan veya dolaylı olarak Birleşmiş Milletler Güvenlik Konseyi tarafından uygulanan yaptırımların kapsamına girmediğini ve Birleşmiş Milletler Güvenlik Konseyi’nin herhangi bir yaptırımını ve Dünyanın herhangi bir ülkesindeki para aklamayla ilgili yasaları ihlal etmediğini ve bu fonların Birleşmiş Milletler Güvenlik Konseyi kararlarıyla uygulanan yaptırımlarla, Amerika Birleşik Devletleri’nin İran yaptırımlarıyla ve kıymetli metaller piyasasının tabi olduğu diğer yaptırımlarla herhangi bir şekilde ilgili olmadıklarını, bu yaptırımlar doğrultusunda ticari ilişkisini yürüteceğini, <strong>${F}</strong>’den temin edilen ürünlerin her ne suretle olursa olsun İran İslam Cumhuriyeti menşeli gerçek ve/veya tüzel kişilerine doğrudan veya dolaylı olarak konu edilmeyeceğini; bu malları, malların meşru sahipleri olduklarının kanıtını ibraz eden kişilerden temin ettiğini; suç faaliyetleri yoluyla elde edilen veya suç faaliyetleriyle ilgili olan ya da suç faaliyetlerini finanse eden, geliştiren veya üzerini örten malların satın alınmasını ve ticaretini önlemek için gerekli bütün önlemleri almış olduğunu; tedarik zincirinin hiçbir halkasında çatışmaları finanse etmediğini, insan hakları ihlallerine, kara para aklamaya ve terörizmin finansmanına karışmadığını; devlet dışı silahlı grupları veya kamusal ve özel güvenlik güçlerini desteklemediğini; bu malları, malların menşe ülkesinin ilgili mevzuatına uygun olarak teslim aldığını; altının/gümüşün menşei hususunda yalan beyanda bulunmadığını; herhangi bir işin veya hizmetin ifasında çocuk işçi kullanmadığını; ilgili çevre mevzuatına uyduğunu ve çevrenin korunmasıyla ve sürdürülebilir kalkınmayla ilgili bütün yasal hükümleri yerine getirdiğini; iş almak veya başka bir avantaj elde etmek amacıyla doğrudan veya aracılar vasıtasıyla yabancı bir devlet görevlisine veya bir özel sektör çalışanına haksız kazanç veya rüşvet teklif etmediğini veya sağlamadığını; OECD Altın Tedarik ve OECD’nin Madenlerin İhtilaflardan Etkilenen ve Yüksek Riskli Bölgelerden Sorumluluk Bilinciyle Tedariki için Gerekli Özeni Gösterme Rehberine ve LBMA Sorumlu Altın/Gümüş Rehberine uyum gösterildiğini; altının/gümüşün çıkarılmasında, naklinde veya ticaretinde sistematik veya genel insan hakları ihlaline taraf olmadığını; müşterinin/hak sahibinin bir tüzel kişi olması durumunda, müşterinin/hak sahibinin bu beyanı kendi hissedarları, yönetim kurulu üyeleri, kendi çalışanları ve temsilcileri adına yaptığını ve bu beyanın kapsamına giren bütün faaliyetleri, kendi tedarikçilerinin, danışmanlarının, müşterilerinin ve diğer ortaklarının bu ilkelerle bağlı olmalarını sağlayacak şekilde yürütmeyi taahhüt ettiğini ve bu beyanda meydana gelen değişiklikleri <strong>${F}</strong>’ye bildireceğini beyan eder.
      </p>

      <p>
        Yukarıdaki beyanlardan herhangi birinin yanlış olduğunun tespit edilmesi halinde, Müşteri/Hak Sahibi, <strong>${F}</strong>’nin bundan dolayı maruz kaldığı her türlü doğrudan ve dolaylı zarar, ziyan ve hasarı <strong>${F}</strong>’nin ilk yazılı talebi üzerine <strong>${F}</strong>’ye ödemeyi ve bundan kaynaklanacak her türlü sorumluluğun münhasıran kendisine ait olacağını kabul ve taahhüt eder.
      </p>

      <div class="sig-section">
        <table class="sig-table">
          <tr>
            <td>
              <div class="sig-hdr">MÜŞTERİ / HAK SAHİBİ</div>
              <div class="sig-line"><strong>Cari Kodu:</strong> ${escapeHtml(v.musteriCariKodu)}</div>
              <div class="sig-line"><strong>Ad/Soyad (Unvan):</strong> ${escapeHtml(v.musteriUnvan)}</div>
              <div class="sig-line"><strong>Adres:</strong> ${escapeHtml(v.musteriAdres)}</div>
              <div class="sig-line"><strong>Vergi Dairesi:</strong> ${escapeHtml(v.musteriVergiDairesi)}</div>
              <div class="sig-line"><strong>T.C. Kimlik / Vergi No:</strong> ${escapeHtml(v.musteriVkn)}</div>
            </td>
            <td style="text-align:center;">
              <div class="sig-hdr">TEMSİLCİ — TARİH, KAŞE, İMZA</div>
              <div class="sig-line"><strong>Tarih:</strong> ${escapeHtml(v.tarihStr)}</div>
              <div class="sig-line" style="margin-top:26px;">Kaşe / İmza</div>
            </td>
          </tr>
        </table>
      </div>
    </div>

    <!-- EK 4: YETKİLENDİRME YAZISI (Yeni Sayfa) -->
    <div class="annex-page">
      <div class="annex-code">EK 4</div>
      <div class="annex-title">
        ${F} ile Müşteri Adına İşlem Yapmaya Yetkili Gerçek Kişi/Kişilerle İlgili Bilgiler
      </div>

      <p>
        Aşağıda adı geçen kişi/kişileri münferiden <strong>${F}</strong> ile yapılacak işlemlerde, Şirketimiz adına kıymetli metal satın alma/satma ve kıymetli metal teslim alma ve/veya kıymetli metal teslim etme, Türk Lirası ve/veya efektif yabancı para teslim alma ve/veya teslim etme işlemlerini yerine getirmeye, işleme konu döviz/kıymetli madeni göndermeye veya gönderilmesine ilişkin talimatlar vermeye ve bu işlemler ile ilgili olarak <strong>${F}</strong> tarafından düzenlenecek Kıymetli Maden Alım/Satım Belgelerini ve/veya Döviz Alım/Satım Belgelerini imzalamaya tam olarak yetkili kıldık.
      </p>

      <table class="auth-table">
        <thead>
          <tr>
            <th style="width:34px;">NO</th>
            <th style="width:27%;">ADI SOYADI<br/>(T.C. KİMLİK NO)</th>
            <th style="width:24%;">İLETİŞİM BİLGİLERİ<br/>(TEL / E-POSTA)</th>
            <th style="width:27%;">ADRES</th>
            <th style="width:16%;">İMZA</th>
          </tr>
        </thead>
        <tbody>
          <tr><td class="col-no">1</td><td></td><td></td><td></td><td></td></tr>
          <tr><td class="col-no">2</td><td></td><td></td><td></td><td></td></tr>
          <tr><td class="col-no">3</td><td></td><td></td><td></td><td></td></tr>
          <tr><td class="col-no">4</td><td></td><td></td><td></td><td></td></tr>
          <tr><td class="col-no">5</td><td></td><td></td><td></td><td></td></tr>
        </tbody>
      </table>

      <p>
        İşbu yetki belgesinde adı geçen kişi/kişilerin imza yetkileri hakkında aksine karar alınması halinde, ilgili karar tarafınıza yazılı olarak bildirilinceye kadar yukarıdaki bilgilerin ve yetkilendirmenin geçerli olacağını kabul, beyan ve taahhüt ederiz.
      </p>

      <div class="sig-section">
        <table class="sig-table">
          <tr>
            <td>
              <div class="sig-hdr">MÜŞTERİ / HAK SAHİBİ TEMSİLCİSİ</div>
              <div class="sig-line"><strong>Cari Kodu:</strong> ${escapeHtml(v.musteriCariKodu)}</div>
              <div class="sig-line"><strong>Ad/Soyad (Unvan):</strong> ${escapeHtml(v.musteriUnvan)}</div>
              <div class="sig-line"><strong>T.C. Kimlik / Vergi No:</strong> ${escapeHtml(v.musteriVkn)}</div>
              ${v.musteriTelefon ? `<div class="sig-line"><strong>Telefon:</strong> ${escapeHtml(v.musteriTelefon)}</div>` : ""}
            </td>
            <td style="text-align:center;">
              <div class="sig-hdr">TARİH, KAŞE, İMZA</div>
              <div class="sig-line"><strong>Tarih:</strong> ${escapeHtml(v.tarihStr)}</div>
              <div class="sig-line" style="margin-top:26px;">Kaşe / İmza</div>
            </td>
          </tr>
        </table>
      </div>
    </div>
  </div>
</body>
</html>`;
}

/**
 * 6698 Sayılı KVKK Kapsamında Müşteri Aydınlatma Metni (A4 HTML).
 * Veri sorumlusu (firma) bilgileri Firma Tanımları'ndan, müşteri bilgileri Cari Kart'tan gelir.
 */
export function buildKvkkSozlesmeHtml(v: CerceveSozlesmeVerisi): string {
  const F = escapeHtml(v.firmaAdi);
  const titleClean = v.firmaAdi.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40) || "KVKK_Aydinlatma_Metni";
  const kvkkWeb = "likyakuyum.com";
  const kvkkEmail = "info@likyakuyum.com";
  const emailDisplay = `<strong>${kvkkEmail}</strong> e-posta adresine`;

  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(titleClean)}_KVKK_Aydinlatma_Metni_${escapeHtml(v.tarihStr)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 18mm 18mm 18mm 18mm;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: #ffffff;
      color: #000000;
      font-family: "Calibri", "Segoe UI", Arial, Helvetica, sans-serif;
      font-size: 10pt;
      line-height: 1.4;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .doc-wrap {
      width: 210mm;
      max-width: 100%;
      margin: 0 auto;
      padding: 18mm;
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
    .doc-subtitle {
      text-align: center;
      font-size: 10pt;
      font-weight: 600;
      margin-bottom: 4px;
      color: #334155;
    }
    .doc-title {
      text-align: center;
      font-size: 11.5pt;
      font-weight: 700;
      line-height: 1.38;
      margin-bottom: 12px;
      text-transform: uppercase;
      page-break-after: avoid;
      break-after: avoid;
    }
    h3 {
      font-size: 10.2pt;
      font-weight: 700;
      margin: 11px 0 4px 0;
      page-break-after: avoid;
      break-after: avoid;
    }
    p {
      margin: 0 0 7px 0;
      text-align: justify;
      orphans: 3;
      widows: 3;
      overflow-wrap: break-word;
      word-wrap: break-word;
    }
    ul.kvkk-list {
      margin: 3px 0 8px 0;
      padding-left: 18px;
    }
    ul.kvkk-list li {
      margin-bottom: 3.5px;
      text-align: justify;
    }
    .info-box {
      border: 1px solid #cbd5e1;
      background: #f8fafc;
      padding: 8px 12px;
      margin: 6px 0 10px 0;
      border-radius: 3px;
      font-size: 9.8pt;
      line-height: 1.5;
    }
    .sig-section {
      margin-top: 16px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .sig-ack {
      font-size: 9.5pt;
      font-style: italic;
      margin-bottom: 10px;
    }
    .sig-table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }
    .sig-table td {
      width: 50%;
      vertical-align: top;
      padding: 8px 10px;
      border: 1px solid #cbd5e1;
      font-size: 9.5pt;
      line-height: 1.48;
    }
    .sig-hdr {
      font-weight: 700;
      text-align: center;
      margin-bottom: 6px;
      text-transform: uppercase;
      border-bottom: 1px solid #e2e8f0;
      padding-bottom: 4px;
    }
    .sig-line {
      margin-bottom: 3px;
      word-wrap: break-word;
    }
  </style>
</head>
<body>
  <div class="doc-wrap">
    <div class="doc-subtitle">Müşteri Aydınlatma Metni</div>
    <div class="doc-title">KİŞİSEL VERİLERİN KORUNMASI KANUNU KAPSAMINDA<br/>MÜŞTERİ AYDINLATMA METNİ</div>

    <p>
      Bu aydınlatma metni, <strong>${F}</strong> (bundan böyle “Şirket” olarak anılacaktır) tarafından 6698 sayılı Kişisel Verilerin Korunması Kanunu’nun (“KVKK”) 10. maddesi ile Aydınlatma Yükümlülüğünün Yerine Getirilmesinde Uyulacak Usul ve Esaslar Hakkında Tebliğ, ilgili ikincil düzenlemeler ile Kişisel Verileri Koruma Kurulu’nun yürürlükteki karar ve ilke kararları çerçevesinde, döviz ve benzeri finansal işlem hizmetlerimizden yararlanan müşterilerimizin kişisel verilerinin işlenmesine ilişkin bilgi sunmak amacıyla hazırlanmıştır.
    </p>

    <h3>1. Veri Sorumlusunun Kimliği</h3>
    <p>Kişisel verileriniz aşağıda kimlik ve iletişim bilgileri yer alan veri sorumlusu sıfatıyla Şirketimiz tarafından işlenmektedir:</p>
    <div class="info-box">
      <div><strong>Unvan:</strong> ${F}</div>
      ${v.firmaAdres ? `<div><strong>Adres:</strong> ${escapeHtml(v.firmaAdres)}</div>` : ""}
      ${v.firmaTelefon ? `<div><strong>Telefon:</strong> ${escapeHtml(v.firmaTelefon)}</div>` : ""}
      <div><strong>E-posta:</strong> ${kvkkEmail}</div>
      <div><strong>Web sitesi:</strong> ${kvkkWeb}</div>
    </div>

    <h3>2. İşlenen Kişisel Veri Kategorileri</h3>
    <p>Şirketimizle döviz veya diğer finansal işlem ilişkisi kurmanız halinde, aşağıda belirtilen kişisel veri kategorileri işlenmektedir:</p>
    <p><strong>a) Kimlik Verileri:</strong> Ad ve soyad, doğum tarihi, doğum yeri, T.C. kimlik numarası (yabancı uyruklu müşteriler için pasaport numarası veya yabancı kimlik numarası), nüfus kayıt bilgileri, imza.</p>
    <p><strong>b) İletişim Verileri:</strong> Telefon numarası, e-posta adresi, adres (ikametgah) bilgisi.</p>
    <p><strong>c) Müşteri İşlem Verileri:</strong> Döviz alım-satım işlem bilgileri, işlem tutarı ve döviz cinsi, işlem tarihi ve saati, müşteri hesap bilgileri, düzenlenen sözleşme bilgileri.</p>
    <p><strong>d) Hukuki Uyum Verileri:</strong> Kurumsal müşteriler adına ibraz edilen şirket evrakları (imza sirküleri, ticaret sicili gazetesi, vergi levhası, yetki belgesi vb.), nihai yararlanan sahibi beyanı ve kimlik belgeleri, MASAK mevzuatı kapsamında PEP (siyasi nüfuz sahibi kişi) sorgusuna ilişkin bilgiler.</p>
    <p><strong>e) Görüntü Verisi:</strong> Şubemizde kurulan kapalı devre kamera kayıt sistemi aracılığıyla elde edilen görüntü kayıtları.</p>

    <h3>3. Kişisel Verilerin İşlenme Amaçları</h3>
    <p>Müşterilerimize ait kişisel veriler aşağıdaki amaçlarla işlenmektedir:</p>
    <ul class="kvkk-list">
      <li>Döviz alım-satım ve ilgili finansal hizmetlere ilişkin sözleşme süreçlerinin yürütülmesi,</li>
      <li>Müşteri kimliğinin tespiti, müşteri tanıma yükümlülüklerinin yerine getirilmesi,</li>
      <li>5549 sayılı Suç Gelirlerinin Aklanmasının Önlenmesi Hakkında Kanun, Mali Suçları Araştırma Kurulu (MASAK) Yönetmelikleri ve ilgili ikincil mevzuat kapsamındaki şüpheli işlem bildirimi, kimlik tespiti ve süregelen izleme yükümlülüklerinin karşılanması,</li>
      <li>T.C. Merkez Bankası düzenlemeleri ve kambiyo mevzuatından doğan yükümlülüklerin yerine getirilmesi,</li>
      <li>Vergi Usul Kanunu, Türk Ticaret Kanunu ve sair mali mevzuat kapsamındaki belge düzenleme ve arşivleme yükümlülüklerinin ifası,</li>
      <li>Olası hukuki uyuşmazlıklarda ispat yükümlülüğünün yerine getirilmesi ve Şirketin meşru menfaatlerinin korunması,</li>
      <li>Yetkili kamu kurum ve kuruluşları ile denetim merciilerinin taleplerinin karşılanması,</li>
      <li>Kurumsal müşterilere ait yetki belgelerinin ve şirket evraklarının doğrulanması.</li>
    </ul>

    <h3>4. Kişisel Verilerin İşlenmesinin Hukuki Dayanakları</h3>
    <p>Müşteri kişisel verileri, KVKK kapsamında aşağıdaki hukuki dayanaklara göre işlenmektedir:</p>
    <ul class="kvkk-list">
      <li><strong>KVKK Madde 5/2-a:</strong> Kanunlarda açıkça öngörülmesi – 5549 sayılı Kanun, TCMB Yönetmelikleri, VUK, TTK ve ilgili MASAK düzenlemelerinden doğan müşteri kimlik tespiti, kayıt tutma ve saklama yükümlülükleri.</li>
      <li><strong>KVKK Madde 5/2-c:</strong> Sözleşmenin kurulması veya ifasıyla doğrudan ilgili olması – döviz alım-satım sözleşmelerinin kurulması ve ifası kapsamında zorunlu olan kişisel veri işleme faaliyetleri.</li>
      <li><strong>KVKK Madde 5/2-ç:</strong> Veri sorumlusunun hukuki yükümlülüğünü yerine getirebilmesi – kambiyo mevzuatı, vergi mevzuatı ve MASAK bildirimleri.</li>
      <li><strong>KVKK Madde 5/2-f:</strong> Veri sorumlusunun meşru menfaatleri – temel hak ve özgürlüklere zarar vermemek kaydıyla hukuki uyuşmazlıklara karşı korunma ve Şirket güvenliğinin sağlanması.</li>
    </ul>

    <h3>5. Kişisel Verilerin Aktarılması</h3>
    <p>Müşteri kişisel verileri aşağıda belirtilen alıcı gruplarıyla ilgili hukuki dayanak çerçevesinde paylaşılabilmektedir:</p>
    <ul class="kvkk-list">
      <li><strong>MASAK, BDDK, TCMB, Hazine ve Maliye Bakanlığı, vergi daireleri ve sair yetkili kamu kurum ve kuruluşları:</strong> Yasal bildirim yükümlülükleri çerçevesinde,</li>
      <li><strong>Yargı mercileri ve kolluk kuvvetleri:</strong> Mahkeme kararı veya yasal zorunluluk kapsamında,</li>
      <li><strong>Bağımsız denetçiler ve mali müşavirler:</strong> Denetim faaliyetleri kapsamında ve yalnızca gerekli ölçüde,</li>
      <li><strong>Grup şirketleri ve iş ortakları:</strong> KVKK’nın 8 ve 9. maddeleri kapsamındaki şartların sağlanması koşuluyla ve bu aydınlatma metninin güncellenmiş versiyonlarında belirtilmek suretiyle.</li>
    </ul>

    <h3>6. Kişisel Verilerin Saklanma Süresi</h3>
    <p>Müşteri kişisel verileri, yasal saklama sürelerine uygun olarak aşağıdaki süreler boyunca muhafaza edilmektedir:</p>
    <ul class="kvkk-list">
      <li><strong>5549 sayılı Kanun ve MASAK düzenlemeleri kapsamında:</strong> İşlem tarihinden itibaren en az 8 (sekiz) yıl,</li>
      <li><strong>VUK kapsamındaki mali kayıtlar:</strong> 5 (beş) yıl,</li>
      <li><strong>TTK kapsamındaki ticari belgeler:</strong> 10 (on) yıl,</li>
      <li><strong>Sözleşme belgeleri ve ikametgah kayıtları:</strong> Sözleşmenin sona ermesinden itibaren 10 (on) yıl (Borçlar Kanunu genel zamanaşımı).</li>
    </ul>
    <p>Saklama sürelerinin sona ermesi veya işlenme amacının ortadan kalkması halinde kişisel verileriniz silinmekte, yok edilmekte ya da anonim hale getirilmektedir.</p>

    <h3>7. Özel Nitelikli Kişisel Veriler</h3>
    <p>
      5549 sayılı Kanun kapsamındaki PEP (Politically Exposed Person) sorgulaması ya da benzer risk değerlendirme süreçleri kapsamında, KVKK Madde 6 anlamında özel nitelikli kişisel veri sayılabilecek bilgiler yalnızca kanunen öngörülen ölçüde ve zorunlu hallerde işlenmekte; bu verilerin güvenliği KVKK Madde 12 ve Kişisel Verileri Koruma Kurulunun belirlediği yeterli önlemler alınmak suretiyle sağlanmaktadır.
    </p>

    <h3>8. Veri Güvenliği</h3>
    <p>
      Şirketimiz, KVKK’nın 12. maddesi uyarınca kişisel verilerinizin hukuka aykırı olarak işlenmesini önlemeye, verilerinize hukuka aykırı olarak erişilmesini engellemeye ve verilerinizin muhafazasını sağlamaya yönelik uygun teknik ve idari tedbirleri almaktadır. Bu kapsamda müşteri bilgileri yalnızca yetkili personel tarafından ve yetkili sistemler üzerinden erişilebilir kılınmakta; veri işleme faaliyetleri Şirketin iç politikaları ve Kişisel Verilerin İşlenmesi ve Korunması Politikası çerçevesinde yürütülmektedir.
    </p>

    <h3>9. Veri Sahiplerinin Hakları</h3>
    <p>KVKK’nın 11. maddesi uyarınca, müşterilerimiz aşağıdaki haklara sahiptir:</p>
    <ul class="kvkk-list">
      <li>Kişisel verilerinin işlenip işlenmediğini öğrenme,</li>
      <li>İşlenmişse buna ilişkin bilgi talep etme,</li>
      <li>İşlenme amacını ve amacına uygun kullanılıp kullanılmadığını öğrenme,</li>
      <li>Yurt içinde veya yurt dışında aktarıldığı üçüncü kişileri öğrenme,</li>
      <li>Eksik veya yanlış işlenmiş verilerin düzeltilmesini isteme,</li>
      <li>KVKK’nın 7. maddesinde öngörülen şartlar çerçevesinde silinmesini veya yok edilmesini isteme,</li>
      <li>Aktarıldığı üçüncü kişilere yukarıdaki işlemlerin bildirilmesini isteme,</li>
      <li>İşlenen verilerin münhasıran otomatik sistemler vasıtasıyla analiz edilmesi suretiyle aleyhine bir sonuç ortaya çıkmasına itiraz etme,</li>
      <li>Kanuna aykırı işlenmesi sebebiyle zarara uğranılması halinde zararın giderilmesini talep etme.</li>
    </ul>
    <p>
      Belirtmek gerekir ki, 5549 sayılı Kanun kapsamında zorunlu tutulan müşteri kimlik tespiti ve işlem kayıtlarına ilişkin veriler bakımından yasal saklama süreleri dolmadan silinme veya yok edilme talebi karşılanamaz; bu husus KVKK’nın 7. maddesi kapsamında yasal bir istisna teşkil etmektedir.
    </p>

    <h3>10. Başvuru Yöntemi</h3>
    <p>Yukarıda belirtilen haklarınızı kullanmaya yönelik başvurularınızı, kimliğinizi ispatlayıcı belgelerle birlikte:</p>
    <ul class="kvkk-list">
      <li>Şirket adresine şahsen elden teslim ederek,</li>
      <li>Islak imzalı dilekçeyle iadeli taahhütlü posta yoluyla göndererek,</li>
      <li>Kayıtlı elektronik posta (KEP) adresimiz aracılığıyla, ya da</li>
      <li>${emailDisplay}, güvenli elektronik imzalı ya da kimlik doğrulamasına olanak tanıyan bir yöntemle ileterek</li>
    </ul>
    <p>
      tarafımıza iletebilirsiniz. Başvurularınız, talebin niteliğine göre en geç otuz (30) gün içinde yanıtlanacaktır. Bu aydınlatma metni, yasal mevzuattaki değişiklikler veya Şirketin iş süreçlerindeki güncellemeler doğrultusunda revize edilebilir. Güncel versiyona şirket internet sitesi aracılığıyla ulaşabilirsiniz.
    </p>

    <div class="sig-section">
      <div class="sig-ack">İşbu KVKK Müşteri Aydınlatma Metni’ni okudum, anladım ve bir nüshasını teslim aldım.</div>
      <table class="sig-table">
        <tr>
          <td>
            <div class="sig-hdr">MÜŞTERİ / VERİ SAHİBİ</div>
            <div class="sig-line"><strong>Cari Kodu:</strong> ${escapeHtml(v.musteriCariKodu)}</div>
            <div class="sig-line"><strong>Ad/Soyad (Unvan):</strong> ${escapeHtml(v.musteriUnvan)}</div>
            <div class="sig-line"><strong>Adres:</strong> ${escapeHtml(v.musteriAdres)}</div>
            ${v.musteriTelefon ? `<div class="sig-line"><strong>Telefon:</strong> ${escapeHtml(v.musteriTelefon)}</div>` : ""}
            <div class="sig-line"><strong>Vergi Dairesi:</strong> ${escapeHtml(v.musteriVergiDairesi)}</div>
            <div class="sig-line"><strong>T.C. Kimlik / Vergi No:</strong> ${escapeHtml(v.musteriVkn)}</div>
            <div class="sig-line"><strong>Tarih:</strong> ${escapeHtml(v.tarihStr)}</div>
            <div class="sig-line" style="margin-top:8px;"><strong>Kaşe / İmza:</strong></div>
          </td>
          <td style="text-align:center;">
            <div class="sig-hdr">${F}</div>
            ${v.firmaAdres ? `<div class="sig-line" style="font-size:9pt;">${escapeHtml(v.firmaAdres)}</div>` : ""}
            ${v.firmaTelefon ? `<div class="sig-line" style="font-size:9pt;">Tel: ${escapeHtml(v.firmaTelefon)}</div>` : ""}
            <div class="sig-line" style="font-size:9pt;">E-posta: ${kvkkEmail}</div>
            <div class="sig-line" style="font-size:9pt;">Web: ${kvkkWeb}</div>
            ${v.firmaVergiDairesi || v.firmaVkn ? `<div class="sig-line" style="font-size:9pt;">${escapeHtml([v.firmaVergiDairesi, v.firmaVkn].filter(Boolean).join(" / "))}</div>` : ""}
            <div class="sig-line" style="margin-top:10px;">Kaşe / İmza</div>
          </td>
        </tr>
      </table>
    </div>
  </div>
</body>
</html>`;
}

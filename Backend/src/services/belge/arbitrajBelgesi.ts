/**
 * Arbitraj karşı bacağının e-Döviz belgesi (docs/ARBITRAJ_EBELGE_RAPOR.md A3–A6). Bacak (TODVZ_FIS_ARBITRAJ) sağlayıcının e-Döviz
 * görünümlerinde yoktur; belge, ana fişin `VODVZ_E_DOVIZ_BELGESI_XSLT` satırı şablon alınarak kurulur: firma, müşteri, tarih, vezne ve
 * gümrük alanları fişindir; bacağa özgü alanlar (tip, başlıklar, para, kur, tutarlar, komisyon / BSMV / KMV, istatistik, geldiği ülke)
 * görünümün kendi formülüyle burada hesaplanır. Formül, aynı değerlerle kesilen bağımsız fişin görünüm satırıyla alan alan karşılaştırılarak
 * doğrulandı (tmp/arbitraj-ebelge-test/kahin.mts). Saf fonksiyonlar.
 *
 * KMV: bacağın KMV'si her zaman tutarın üstüne eklenir (Yusuf'un vezne kaydı: satış bacağında TL = tutar + komisyon + BSMV + KMV,
 * rapor/kaynak.ts ARBITRAJ_NET_TL_SQL; "kura dahil" firmada ArbitrajModal KMV'yi 0 hesaplar) → belgede KMV_KURA_DAHIL = false.
 */

export interface ArbitrajBacagi {
  /** Ana fişin FIS_ID'si */
  fisId: number;
  /** Bacağın yönü: 0 alış, 1 satış (rapor/kaynak.ts ARBITRAJ_TIP_SQL) */
  tip: 0 | 1;
  belgeNo: string;
  /** Bacağın ETTN'si, yoksa aynı numaralı giden kaydının UUID'si; ikisi de yoksa boş (gönderimde üretilir) */
  uuid: string | null;
  paraId: number;
  /** Para tanımının kodu (TODVZ_PARA.KOD) */
  paraKodu: string;
  paraAdi: string;
  /** Para tanımının XML kodu (TODVZ_PARA.XML_PARA_KODU); kıymetli madende çoğu kez boş */
  xmlParaKodu: string | null;
  /** Para tanımının parite işlemi işareti (TODVZ_PARA.PARITE_ISLEMI; EUR gibi USD'ye çarpanla bağlı paralar) */
  pariteIslemi?: boolean;
  miktar: number;
  kur: number;
  /** TL tutar (komisyon / vergiler hariç) */
  tutar: number;
  komisyon: number;
  bmv: number;
  kmvOrani: number;
  kmv: number;
  istatistikKod: string | null;
  istatistikFisTipi: number | null;
  /** Fişin geldiği ülkesi (TODVZ_FIS.ULKE_ID → TODVZ_ULKE); alış belgesinde, şablon satış belgesiyse kullanılır */
  ulkeAd?: string | null;
  ulkeKod?: string | null;
}

const BASLIK: Record<0 | 1, { b1: string; b2: string; b3: string; tur: string }> = {
  0: { b1: "e-DÖVİZ VE KIYMETLİ MADEN ALIM BELGESİ", b2: "ALIM BELGESİ", b3: "SATIN ALINAN DÖVİZE/EFEKTİFE AİT BİLGİLERİ", tur: "ALIM" },
  1: { b1: "e-DÖVİZ VE KIYMETLİ MADEN SATIM BELGESİ", b2: "SATIM BELGESİ", b3: "SATILAN DÖVİZE/EFEKTİFE AİT BİLGİLERİ", tur: "SATIM" },
};
const yuvarla6 = (x: number) => Math.round(x * 1e6) / 1e6;
const bos = (v: unknown) => String(v ?? "").trim() === "";

/**
 * Bacağın `VODVZ_E_DOVIZ_BELGESI_XSLT` satırı: `sablon` ana fişin görünüm satırı (fiş düzeyi alanlar ondan), bacağa özgü alanlar görünümün
 * formülüyle (T = TL tutar, M = miktar, K = kur):
 *  - Ortak: USD karşılık kuru (Pricing) = USD'de 1, parite işlemli parada (EUR) K, diğerlerinde (GBP, altın) 1/K (6 hane);
 *    dolar karşılığı = USD'de M, diğerlerinde M×K; TL karşılığı = TaxableAmount = TaxExclusive = T; TaxAmount = KMV, TaxPercent = KMV oranı.
 *  - Alış: Payment = K; LineExtension = T (TRY); Payable = M (para cinsi); TaxInclusive = T; yazıyla = T − komisyon − BSMV − KMV;
 *    geldiği ülke fişin ülkesi (yoksa Türkiye).
 *  - Satış: Payment = 1/K; LineExtension = M (para cinsi); Payable = TaxInclusive = T + KMV (TRY); yazıyla = T + komisyon + BSMV + KMV;
 *    geldiği ülke boş.
 */
export function arbitrajXsltSatiri(sablon: Record<string, any>, b: ArbitrajBacagi): Record<string, any> {
  const T = Number(b.tutar) || 0, M = Number(b.miktar) || 0, K = Number(b.kur) || 0;
  const kom = Number(b.komisyon) || 0, bmv = Number(b.bmv) || 0, kmv = Number(b.kmv) || 0;
  const xml = bos(b.xmlParaKodu) ? null : String(b.xmlParaKodu).trim();
  const usd = String(b.paraKodu || "").trim().toUpperCase() === "USD" || (xml || "").toUpperCase() === "USD";
  const satis = b.tip === 1, h = BASLIK[b.tip];
  const ters = K ? 1 / K : 0;
  // Geldiği ülke yalnız alış belgesinde: şablon (ana fiş) alışsa onunki, değilse fişin ülkesi, o da yoksa Türkiye (görünümün varsayılanı)
  const sablonAlis = Number(sablon.TIP) === 0;
  const ulke = satis ? null : sablonAlis && !bos(sablon.GELDIGI_ULKE) ? sablon.GELDIGI_ULKE : (b.ulkeAd?.trim() || "Türkiye");
  const ulkeKodu = satis ? null : sablonAlis && !bos(sablon.GELDIGI_ULKE) ? sablon.GELDIGI_ULKE_KODU : (b.ulkeKod?.trim() || "TR");
  return {
    ...sablon,
    FIS_ID: b.fisId,
    UUID: b.uuid || null,
    TIP: b.tip,
    ID: b.belgeNo,
    BASLIK1: h.b1,
    BASLIK2: h.b2,
    BASLIK3: h.b3,
    CreditNoteTypeCode: h.tur,
    ISTATISTIK_NO: b.istatistikKod,
    GELDIGI_ULKE: ulke,
    GELDIGI_ULKE_KODU: ulkeKodu,
    KOMISYON: kom,
    BMV: bmv,
    CurrencyCode: xml,
    PARA_KODU: b.paraKodu,
    PARA_ADI: b.paraAdi,
    PARA_ACIKLAMA: b.paraAdi,
    KUR: K,
    PricingExchangeRate: usd ? 1 : b.pariteIslemi ? K : yuvarla6(ters),
    PaymentExchangeRate: satis ? ters : K,
    DOLAR_KARSILIGI: usd ? M : M * K,
    TL_KARSILIGI: T,
    TaxableAmount: T,
    TaxAmount: kmv,
    TaxPercent: Number(b.kmvOrani) || 0,
    TaxableAmount_KDV: 0,
    TaxAmount_KDV: 0,
    TaxPercent_KDV: 0,
    PayableAmount: satis ? T + kmv : M,
    PayableAmountCurrency: satis ? "TRY" : xml,
    LineExtensionAmount: satis ? M : T,
    LineExtensionAmountCurrency: satis ? xml : "TRY",
    TaxExclusiveAmount: T,
    TaxInclusiveAmount: satis ? T + kmv : T,
    YAZIYLA: satis ? T + kom + bmv + kmv : T - kom - bmv - kmv,
    KMV_KURA_DAHIL: false,
  };
}

/**
 * Bacağın Kaynak başlığı (`EbelgeKaynakRepository.dovizDetay`'ın döndürdüğü `{ ...X, ...D }` biçimi): görünüm satırı + gönderime hazır
 * fiş görünümünün kolonları (ana fişin satırından; bacağa özgüler bacaktan) + fiş alanları (banka hesabı, USD gişe kuru, not, iptal günü).
 * `anaFis` ana fişin `VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI` satırı + fiş alanlarıdır.
 */
export function arbitrajKaynakBasligi(sablon: Record<string, any>, anaFis: Record<string, any>, b: ArbitrajBacagi): Record<string, any> {
  return {
    ...arbitrajXsltSatiri(sablon, b),
    ...anaFis,
    BELGE_ID: b.fisId,
    FIS_TIPI: b.tip,
    BELGE_NO: b.belgeNo,
    ETTN: b.uuid || null,
    MIKTAR: Number(b.miktar) || 0,
    PARA_ID: b.paraId,
    PARA_KODU: b.paraKodu,
    E_BELGE_DURUMU: 0,
    E_BELGE_HATA_ACIKLAMASI: null,
    ISTATISTIK_KOD: b.istatistikKod,
    ISTATISTIK_FIS_TIPI: b.istatistikFisTipi,
    ARBITRAJ: 1,
  };
}

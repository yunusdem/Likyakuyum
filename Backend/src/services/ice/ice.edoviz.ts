import { escapeXml, maskSensitive } from "./ice.client.js";
import { callWithSession } from "./ice.session.js";
import { IceConnectionConfig } from "./ice.types.js";
import { EDovizSurum, edovizSurumu } from "./ice.edovizSurum.js";
import { HESAP_KURU_ONDALIK, edovizUblXml } from "./ubl/edovizBuilder.js";
import { KIYMETLI_MADEN_XML_KODLARI, isGibKiymetliMadenKodu } from "../belge/kiymetliMaden.js";
import { ApiError } from "../../utils/ApiError.js";
import { HttpStatus } from "../../constants/httpStatusCodes.js";
import { logger } from "../../utils/logger.js";

/**
 * e-Döviz (Döviz Alım/Satım Belgesi) ICE operasyonları.
 *
 * Kaynak: docs/ice/integration-2026-09-09.wsdl
 *
 * ## Doğrulanan noktalar
 *
 * 1. e-Döviz **fatura değildir**; UBL `CreditNote` tabanlı, yetkili müessese belgesidir.
 *    Bu yüzden e-Fatura/e-Arşiv hattından gönderilemez, kendi ucu vardır.
 *
 * 2. `preview_edoviz_basic`, `send_edoviz_basic` ile **aynı girdiyi** (`eDoviz_Belge`)
 *    alır ve yalnızca metin döndürür — yani **mali sonuç doğurmadan** doğrulama
 *    yapılabilir. e-Gider Pusulası'nda olmayan bu güvence burada var; gönderim
 *    öncesi her belge için önizleme çalıştırılır.
 *
 * 3. Alan sırası `eDoviz_Belge` sequence'ı ile birebir aynı olmak zorundadır:
 *    Login_Request_Header, Baslik_Bilgileri, Yetkili_Muessese, Musteri,
 *    Alis_Satis_Bilgileri, Odeme_Bilgileri, Ek_Bilgiler, Komisyon_Bilgileri,
 *    Kiymetli_Maden_Bilgileri, Tutar_Bilgileri, BuyBack, TutarHesaplanmasin.
 *
 * 4. İki gövde sürümü vardır (docs/EDOVIZ_SURUM2_YOL_HARITASI.md). 1.0 eski ICE gövdesidir. 2.0, GİB'in e-Döviz
 *    paketi v1.3'üne (30.11.2026) göre ICE'nin değiştirdiği gövdedir: Yetkili_Muessese'de dosya no (SUBENO),
 *    Musteri'de Uyruk, iki blokta Kur_Bilgisi (yönlü kur), Odeme_Bilgileri'nde yalnız müşteri / büro ödeme
 *    yöntemi; CreditNoteTypeCode ALIM / SATIM. Hangisinin gideceğine ICE adresinin WSDL'i karar verir
 *    (ice.edovizSurum.ts); 2.0'da gönderimden önce GİB kuralları ICE'ye gitmeden denetlenir.
 */

export interface EDovizTaraf {
  vknTckn?: string;
  pasaportNo?: string;
  unvan?: string;
  ad?: string;
  soyad?: string;
  adres?: string;
  ulke?: string;
  sehir?: string;
  ilce?: string;
  vergiDairesi?: string;
  telefon?: string;
  eposta?: string;
  ticaretSicilNo?: string;
  musteriTuru?: string;
  /** 2.0: müşterinin uyruğu (ISO 3166 iki harf, ör. TR); GİB NationalityID. */
  uyruk?: string;
}

/** 2.0 ödeme yöntemleri (ICE Odeme_Yontemleri; GİB PaymentMeansCode 10 / 46 / 55 / 68). */
export type EDovizOdemeYontemi = "NAKIT" | "EFTHAVALE" | "KREDIKARTIBANKAKARTI" | "ODEMESISTEMLERI";

export interface EDovizGirdi {
  /**
   * Firmanın e-Belge logo / imza / kaşesi (docs/EBELGE_LOGO_KASE_YOL_HARITASI.md): yalnız gönderim anında sunucu
   * doldurur (kuyruk), kuyruğa yazılmaz; 2.0 UBL'inin görünüm şablonuna gömülür.
   */
  gorseller?: import("../belge/ebelgeGorselXslt.js").EbelgeGorselleri;
  belgeNo: string;
  uuid: string;
  profileId: string;
  creditNoteTypeCode: string;
  duzenlemeTarihi: string;
  duzenlemeSaati: string;
  notlar?: string[];
  /** Vezne kodu ve döviz adı (fişten): 2.0 UBL'inin standart notlarına yazılır (edovizBuilder standartNotlar). */
  vezne?: string;
  paraAdi?: string;
  yetkiliMuessese: EDovizTaraf;
  musteri: EDovizTaraf;
  alisSatis: {
    dovizKodu: string;
    dolarKarsilikKuru: number;
    tlKarsilikKuru: number;
    vergiOrani: number;
    vergiTutari: number;
    vergiMatrah: number;
    dovizMiktar: number;
  };
  /**
   * WSDL'de blok isteğe bağlı görünse de içindeki `Odeme_Yontemi` ve
   * `Son_Odeme_Tarihi` zorunlu; ICE blok hiç gelmediğinde null referans hatası
   * verip isteği reddediyor. Bu yüzden her belgede gönderilir.
   */
  odeme: {
    yontemi: "NAKIT" | "EFTHAVALE" | "KREDIKARTIBANKAKARTI" | "DIGER";
    sonOdemeTarihi: string;
    aciklama?: string;
    /**
     * Yetkili Müessese Dosya Numarası — 1.0'da ICE ödeme hesap bloğunda zorunlu tutuyor; 2.0'da Yetkili_Muessese
     * bloğunda gider ve GİB belgesinde SUBENO olur.
     */
    yetkiliMuesseseDosyaNo?: string;
    /** 2.0: müşterinin ödeme yöntemi (alımda döviz tarafı, satımda TL tarafı). */
    musteriYontemi?: EDovizOdemeYontemi;
    /** 2.0: döviz bürosunun ödeme yöntemi (alımda TL tarafı, satımda döviz tarafı). */
    buroYontemi?: EDovizOdemeYontemi;
  };
  /**
   * İstatistik kodu (TCMB/Hazine döviz işlem istatistiği). ICE bunu belge türüyle
   * (alım/satım) doğrular; gümrük bilgisi olmayan fişte de gönderilmesi gerekir,
   * bu yüzden Ek_Bilgiler'den bağımsız tutulur.
   */
  istatistikNo?: string;
  ekBilgiler?: {
    istatistikNo?: string;
    geldigiUlke?: string;
    gelisNedeni?: string;
    ihracatYabanciSermaye: boolean;
    gumrukBeyanTarihi: string;
    gumrukBeyanNo?: string;
    dbtTarihi: string;
    dbtSayi?: string;
    gmtyTarihi: string;
    gmtySayi?: string;
    vezne?: string;
  };
  komisyon?: { vergiHaric?: number; vergi?: number; dahilToplam?: number };
  /** Kıymetli maden içermeyen döviz işlemlerinde adet sıfır gönderilir. */
  kiymetliMaden?: { ad?: string; adet?: number };
  /** BuyBack (geri alım) komisyonu; yoksa sıfır. */
  buyBackKomisyonTutari?: number;
  tutar: {
    miktar: number;
    kod: string;
    tlKarsilikKuru: number;
    dolarKarsilikKuru: number;
    safAltinKarsiligi: number;
    /**
     * WSDL'de Saf_Altin_Karsiligi ile Vergi_Orani arasında iki metin alanı var
     * (hem üretim hem test sunucusunda). Hiç gönderilmediklerinde .NET tarafında
     * null kalıyor; ICE vergi kodunu tabloda aradığı için null referans veriyor.
     * Döviz alım/satımında uygulanan vergi BSMV'dir (GİB kodu 0021); oran ve
     * tutar fişten gelir, alımda sıfır olabilir.
     */
    vergiAdi: string;
    vergiKodu: string;
    /**
     * 2.0: belgenin hesap kuru (GİB PaymentExchangeRate/CalculationRate, yönlü, en çok 10 ondalık — paket v1.4 kural 25):
     * ALIM döviz→TL (TL ÷ döviz), SATIM TL→döviz (döviz ÷ vergi hariç TL); bkz. hesapKuruHesapla.
     * ICE bunu Tutar_Bilgileri.TL_Karsilik_Kuru'dan okur; Kur_Bilgisi yalnız belgede görünen "Uygulanan Kur" yazısıdır ve
     * okunur TL kuru (tlKarsilikKuru) gider (ICE TEST 23.11.2026: yalnız bu alan değişince satımdaki hesap hatası kalktı).
     */
    hesapKuru?: number;
    /**
     * KMV kura dahil satış: KMV ödenecek TL'nin içinde; vergi hariç = ödenecek − KMV (edovizKmvDuzelt). Belgedeki
     * "K.M.V. kura dahildir." notu KMV'li satışta yalnız bu işaretle yazılır.
     */
    kmvKuraDahil?: boolean;
    /** 2.0: USD karşılık kuru (döviz → USD; USD belgede 1). GİB PricingExchangeRate; ICE send_edoviz kayıt için istiyor. */
    usdKuru?: number;
    lineExtensionAmount: number;
    taxExclusiveAmount: number;
    taxInclusiveAmount: number;
    payableAmount: number;
    vergiOrani: number;
    vergiMatrahi: number;
    vergiTutari: number;
  };
  /** true ise ICE toplamları yeniden hesaplamaz; gönderdiğimiz tutarlar kullanılır. */
  tutarHesaplanmasin: boolean;
}

export interface IceEDovizSatirSonucu {
  success?: boolean | string;
  shema_is_validate?: boolean | string;
  schematron_is_validate?: boolean | string;
  ettn?: string;
  ID?: string;
  response_message?: string;
}

export interface IceEDovizSonucu {
  success?: boolean | string;
  response_code?: number | string;
  response_message?: string;
  CreditNoteType_responseTypes?: {
    CreditNoteType_responseType?: IceEDovizSatirSonucu | IceEDovizSatirSonucu[];
  };
}

const alan = (ad: string, deger: unknown): string => {
  if (deger === undefined || deger === null) return "";
  const metin = String(deger).trim();
  if (!metin) return "";
  return `<${ad}>${escapeXml(metin)}</${ad}>`;
};

/**
 * Metin alanı: boş olsa da etiket yazılır. ICE (.NET) tarafında XML'de hiç
 * gelmeyen metin `""` değil `null` olur ve sunucu ona dokunduğu anda "Nesne
 * başvurusu bir nesnenin örneğine ayarlanmadı" hatası verir. Boş etiket ise
 * `""` olarak okunur. Tarih ve sayı alanlarında bu yapılmaz: boş `<X></X>`
 * tarih/sayı olarak ayrıştırılamaz; onlar için `alan` kullanılır.
 */
const metin = (ad: string, deger: unknown): string =>
  `<${ad}>${escapeXml(deger === undefined || deger === null ? "" : String(deger).trim())}</${ad}>`;

/** Boş bloğu hiç göndermemek için: içi boşsa etiket de üretilmez. */
const blok = (ad: string, icerik: string): string => (icerik ? `<${ad}>${icerik}</${ad}>` : "");

/** 2.0'da sona eklenen alan: müşteride Uyruk, yetkili müessesede dosya no (WSDL sırası: her ikisi de en sonda). */
const tarafXml = (ad: string, t: EDovizTaraf, musteriMi: boolean, surum: EDovizSurum = 1, dosyaNo?: string): string =>
  blok(
    ad,
    metin("Vkn_Tckn", t.vknTckn) +
      (musteriMi ? metin("Pasaport_No", t.pasaportNo) : "") +
      metin("Unvan", t.unvan) +
      metin("Adi", t.ad) +
      metin("Soyadi", t.soyad) +
      metin("Adres", t.adres) +
      metin("Ulke", t.ulke) +
      metin("Sehir", t.sehir) +
      metin("Ilce", t.ilce) +
      metin(musteriMi ? "VergiDairesi" : "Vergi_Dairesi", t.vergiDairesi) +
      metin("Web_Site", "") +
      metin("Telefon", t.telefon) +
      metin("Fax", "") +
      metin("Email", t.eposta) +
      metin("Ticaret_Sicil_No", t.ticaretSicilNo) +
      (musteriMi ? metin("Musteri_Turu", t.musteriTuru) : "") +
      (surum === 2 ? (musteriMi ? metin("Uyruk", t.uyruk) : metin("Yetkili_Muessese_Dosya_Numarası", dosyaNo)) : "")
  );

/** Belge türü: girdi 1.0 kodunu taşır (DOVIZALIMBELGESI / DOVIZSATIMBELGESI); 2.0'da GİB kodu ALIM / SATIM gider. */
export const alimBelgesiMi = (kod: string): boolean => kod === "DOVIZALIMBELGESI" || kod === "ALIM";
/** Kıymetli maden (altın) belgesi mi — GİB senaryosu EKIYMETLIMADENBELGE (dovizGirdisi altın fişinde koyar). */
export const kiymetliMadenBelgesiMi = (g: Pick<EDovizGirdi, "profileId">): boolean =>
  String(g.profileId || "").trim().toUpperCase() === "EKIYMETLIMADENBELGE";
const belgeTipiKodu = (kod: string, surum: EDovizSurum): string =>
  surum === 2 ? (alimBelgesiMi(kod) ? "ALIM" : kod === "DOVIZSATIMBELGESI" || kod === "SATIM" ? "SATIM" : kod) : kod;

/** Kur metni: en çok 6 ondalık, bilimsel gösterim yok (GİB CalculationRate kuralı). */
const kurMetni = (n: number | undefined): string => {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  return v.toFixed(6).replace(/\.?0+$/, "");
};

/**
 * Ek_Bilgiler bloğu. GİB e-Döviz Teknik Kılavuzu (v1.0, 3.12 AdditionalDocumentReference):
 * "Döviz ALIM belgesine ISTATISTIKNO, GELDIGIULKE, GELISNEDENI yazılacaktır. Döviz alım
 * belgesi ihracat ya da yabancı sermaye bedeli için düzenlendiği durumda ek olarak
 * gümrük beyanname / DBT / GMTY tarih-no bilgileri yazılacaktır."
 *
 * Yani bu alanlar yalnızca alım belgesine aittir. SATIM belgesinde gönderilmeleri
 * (boş etiket olarak bile) ICE'de "ISTATISTIKNO ile Belge türü uyumsuzluğu" retine
 * yol açtı; satımda hiç yazılmazlar. Blok ve Ihracat_Yabanci_Sermaye (zorunlu boolean)
 * her belgede gider; tarih alanları yalnızca kaynakta varsa yazılır (uydurulmaz).
 */
const ekBilgilerXml = (g: EDovizGirdi): string => {
  const alim = alimBelgesiMi(g.creditNoteTypeCode);
  const e = g.ekBilgiler;
  return (
    `<Ek_Bilgiler>` +
    // ICE'nin gözlenen kuralı GİB metninden farklı: Istatistik_No her iki türde de
    // bekleniyor ve kodun türü belge türüyle (alım/satım) eşleşmeli. Satımda alanı
    // hiç göndermemek de, boş göndermek de, alış kodu göndermek de aynı reti verdi:
    // "ISTATISTIKNO ile Belge türü uyumsuzluğu". Kod, fişin istatistik tanımından
    // gelir; türü servis katmanında ICE'ye gitmeden doğrulanır.
    metin("Istatistik_No", g.istatistikNo ?? e?.istatistikNo) +
    metin("Geldigi_Ulke", e?.geldigiUlke) +
    metin("Gelis_Nedeni", e?.gelisNedeni) +
    `<Ihracat_Yabanci_Sermaye>${alim && e?.ihracatYabanciSermaye ? "true" : "false"}</Ihracat_Yabanci_Sermaye>` +
    (alim
      ? alan("Gumruk_Beyan_Tarihi", e?.gumrukBeyanTarihi) +
        metin("Gumruk_Beyan_No", e?.gumrukBeyanNo) +
        alan("DBT_Tarihi", e?.dbtTarihi) +
        metin("DBT_Sayi", e?.dbtSayi) +
        alan("GMTY_Tarihi", e?.gmtyTarihi) +
        metin("GMTY_Sayi", e?.gmtySayi)
      : "") +
    metin("Vezne", e?.vezne) +
    `</Ek_Bilgiler>`
  );
};

/**
 * `eDoviz_Belge` gövdesini üretir. Alan sırası WSDL sequence'ı ile birebir aynıdır;
 * sıra bozulursa ICE belgeyi reddeder.
 */
export const buildEDovizInnerXml = (loginHeaderXml: string, g: EDovizGirdi, surum: EDovizSurum = 1): string =>
  `<_eDovizBelge>` +
  loginHeaderXml +
  blok(
    "Baslik_Bilgileri",
    alan("ID", g.belgeNo) +
      alan("UUID", g.uuid) +
      alan("ProfileID", g.profileId) +
      alan("CreditNoteTypeCode", belgeTipiKodu(g.creditNoteTypeCode, surum)) +
      alan("Duzenleme_Tarihi", g.duzenlemeTarihi) +
      alan("Duzenleme_Saati", g.duzenlemeSaati) +
      // Notlar .NET tarafında dizidir; etiket hiç gelmezse null olur ve sunucu
      // üzerinde döngü kurduğu anda null referans verir. Boş da olsa gönderilir.
      `<Notlar>${(g.notlar || []).map((n) => alan("string", n)).join("")}</Notlar>`
  ) +
  tarafXml("Yetkili_Muessese", g.yetkiliMuessese, false, surum, g.odeme.yetkiliMuesseseDosyaNo) +
  tarafXml("Musteri", g.musteri, true, surum) +
  blok(
    "Alis_Satis_Bilgileri",
    alan("Doviz_Kodu", g.alisSatis.dovizKodu) +
      alan("Dolar_Karsilik_Kuru", surum === 2 ? kurMetni(g.tutar.usdKuru ?? 0) : g.alisSatis.dolarKarsilikKuru) +
      alan("TL_Karsilik_Kuru", g.alisSatis.tlKarsilikKuru) +
      (surum === 2 ? alan("Kur_Bilgisi", kurMetni(g.alisSatis.tlKarsilikKuru)) : "") +
      alan("Vergi_Orani", g.alisSatis.vergiOrani) +
      alan("Vergi_Tutari", g.alisSatis.vergiTutari) +
      alan("Vergi_Matrah", g.alisSatis.vergiMatrah) +
      alan("Doviz_Miktar", g.alisSatis.dovizMiktar)
  ) +
  (surum === 2
    ? // 2.0: yalnız iki zorunlu enum; son ödeme tarihi, açıklama ve hesap blokları ICE gövdesinden kalktı.
      `<Odeme_Bilgileri>` +
      alan("Musteri_Odeme_Yontemi", g.odeme.musteriYontemi || "NAKIT") +
      alan("Doviz_Burosu_Odeme_Yontemi", g.odeme.buroYontemi || "NAKIT") +
      `</Odeme_Bilgileri>`
    : odemeBilgileri1Xml(g)) +
  // Ek_Bilgiler nesnesi ICE tarafında koşulsuz okunuyor; blok hiç gelmezse null
  // referans verir. Blok her zaman gönderilir ama gümrük tarihleri uydurulmaz:
  // tarih alanları yalnızca kaynak fişte varsa yazılır (.NET'te eksik tarih
  // null olmaz, varsayılan değer alır). Metin alanları boş da olsa yazılır.
  ekBilgilerXml(g) +
  // Komisyon, kıymetli maden ve BuyBack blokları her belgede gönderilir. ICE bu
  // blokları koşulsuz okuduğu için blok hiç gelmediğinde null referans hatası
  // veriyor. Komisyonsuz, madensiz ve buyback'siz bir döviz alımında bu alanların
  // gerçek değeri sıfırdır; uydurma veri değil, fişin kendi değeridir.
  blok(
    "Komisyon_Bilgileri",
    alan("Komisyon_Tutar_Vergi_Haric", g.komisyon?.vergiHaric ?? 0) +
      alan("Komisyon_Tutar_Vergi", g.komisyon?.vergi ?? 0) +
      alan("Komisyon_Dahil_Toplam", g.komisyon?.dahilToplam ?? 0)
  ) +
  blok(
    "Kiymetli_Maden_Bilgileri",
    metin("Kiymetli_Maden_Adi", g.kiymetliMaden?.ad) + alan("Adet", g.kiymetliMaden?.adet ?? 0)
  ) +
  blok(
    "Tutar_Bilgileri",
    alan("Miktar", g.tutar.miktar) +
      alan("Kod", g.tutar.kod) +
      // 2.0: Kur_Bilgisi = görünen TL kuru, TL_Karsilik_Kuru = hesap kuru (belgenin CalculationRate'i); bkz. tutar.hesapKuru
      (surum === 2 ? alan("Kur_Bilgisi", kurMetni(g.tutar.tlKarsilikKuru)) : "") +
      (surum === 2 ? alan("TL_Karsilik_Kuru", kurMetni(g.tutar.hesapKuru)) : alan("TL_Karsilik_Kuru", g.tutar.tlKarsilikKuru)) +
      alan("Dolar_Karsilik_Kuru", surum === 2 ? kurMetni(g.tutar.usdKuru ?? 0) : g.tutar.dolarKarsilikKuru) +
      alan("Saf_Altin_Karsiligi", g.tutar.safAltinKarsiligi) +
      metin("Vergi_Adi", g.tutar.vergiAdi) +
      metin("Vergi_Kodu", g.tutar.vergiKodu) +
      alan("Vergi_Orani", g.tutar.vergiOrani) +
      alan("Vergi_Matrahi", g.tutar.vergiMatrahi) +
      alan("Vergi_Tutari", g.tutar.vergiTutari) +
      tutarlarXml(g, surum) +
      alan("PayableAmount", g.tutar.payableAmount)
  ) +
  blok("BuyBack", alan("Komisyon_Tutari", g.buyBackKomisyonTutari ?? 0)) +
  `<TutarHesaplanmasin>${g.tutarHesaplanmasin ? "true" : "false"}</TutarHesaplanmasin>` +
  `</_eDovizBelge>`;

/** LineExtension / TaxExclusive / TaxInclusive: 1.0'da fişteki gibi, 2.0'da surum2Tutarlari (bkz. orası). */
const tutarlarXml = (g: EDovizGirdi, surum: EDovizSurum): string => {
  const t =
    surum === 2
      ? surum2Tutarlari(g)
      : { karsilik: g.tutar.lineExtensionAmount, vergiHaric: g.tutar.taxExclusiveAmount, vergiDahil: g.tutar.taxInclusiveAmount };
  return alan("LineExtensionAmount", t.karsilik) + alan("TaxExclusiveAmount", t.vergiHaric) + alan("TaxInclusiveAmount", t.vergiDahil);
};

/** 1.0 Odeme_Bilgileri bloğu (eski ICE gövdesi; değiştirilmedi). */
const odemeBilgileri1Xml = (g: EDovizGirdi): string =>
  blok(
    "Odeme_Bilgileri",
    alan("Odeme_Yontemi", g.odeme.yontemi) +
      alan("Son_Odeme_Tarihi", g.odeme.sonOdemeTarihi) +
      metin("Aciklama", g.odeme.aciklama) +
      // Hesap blokları WSDL'de isteğe bağlı görünür ama ICE nesne olarak okuyor;
      // gelmediğinde null referans verir. Nakit ödemede içerik yoktur, boş gider.
      // "Numarası" etiketindeki Türkçe karakter WSDL'de böyle tanımlı; değiştirilmez.
      // Dosya numarası ICE'de zorunlu ("Yetkili Müessese Dosya Numarası gönderilmek
      // zorundadır"). Alımda ödemeyi yapan, satımda ödeme yapılan taraf müessesedir;
      // ICE hangisini okuduğunu belirtmediği için iki blokta da gönderilir.
      `<Odeme_Yapan_Hesap>${metin("Yetkili_Muessese_Dosya_Numarası", g.odeme.yetkiliMuesseseDosyaNo)}${metin("Sube_Kodu", "")}${metin("Odeme_Aciklamasi", "")}</Odeme_Yapan_Hesap>` +
      `<Odeme_Yapilan_Hesap>${metin("Yetkili_Muessese_Dosya_Numarası", g.odeme.yetkiliMuesseseDosyaNo)}${metin("Sube_Kodu", "")}${metin("Odeme_Aciklamasi", "")}</Odeme_Yapilan_Hesap>`
  );

/** GİB e-Döviz şematronundaki ISO 4217 listesi (paket v1.3, earsiv_schematron.xsl CurrencyCodeList). */
const GIB_PARA_KODLARI = new Set(
  ("AED,AFN,ALL,AMD,ANG,AOA,ARS,AUD,AWG,AZN,BAM,BBD,BDT,BGN,BHD,BIF,BMD,BND,BOB,BOV,BRL,BSD,BTN,BWP,BYN,BZD,CAD,CDF," +
    "CHE,CHF,CHW,CLF,CLP,CNY,COP,COU,CRC,CUC,CUP,CVE,CZK,DJF,DKK,DOP,DZD,EEK,EGP,ERN,ETB,EUR,FJD,FKP,GBP,GEL,GHS,GIP," +
    "GMD,GNF,GTQ,GWP,GYD,HKD,HNL,HRK,HTG,HUF,IDR,ILS,INR,IQD,IRR,ISK,JMD,JOD,JPY,KES,KGS,KHR,KMF,KPW,KRW,KWD,KYD,KZT," +
    "LAK,LBP,LKR,LRD,LSL,LTL,LVL,LYD,MAD,MDL,MGA,MKD,MMK,MNT,MOP,MRU,MUR,MVR,MWK,MXN,MXV,MYR,MZN,NAD,NGN,NIO,NOK,NPR," +
    "NZD,OMR,PAB,PEN,PGK,PHP,PKR,PLN,PYG,QAR,RON,RSD,RUB,RWF,SAR,SBD,SCR,SDG,SEK,SGD,SHP,SLE,SLL,SOS,SRD,SSP,STD,STN," +
    "SVC,SYP,SZL,THB,TJS,TMT,TND,TOP,TRY,TTD,TWD,TZS,UAH,UGX,USD,USN,USS,UYI,UYU,UYW,UZS,VEF,VND,VUV,WST,XAD,XAF,XAG," +
    "XAU,XBA,XBB,XBC,XBD,XCD,XCG,XDR,XFU,XOF,XPD,XPF,XPT,XSU,XTS,XUA,XXX,VED,VES,YER,ZAR,ZMK,ZMW,ZWG,ZWL").split(",")
);

/** Kuruşa yuvarlama (XSLT round(): yarım yukarı; pozitif tutarlarda Math.floor(x × 100 + 0.5)). */
const kurus = (x: number): number => Math.floor(x * 100 + 0.5);

/**
 * ICE'nin SATIM hesap denetimi (ICE TEST, 23.11.2026, docs/EDOVIZ_SURUM2_YOL_HARITASI.md §4b): `TaxExclusive × kur` kuruşa yuvarlanıp
 * karşılık tutarla karşılaştırılır; ters yön (karşılık ÷ kur) denetlenmez. ALIM'da çarpım denetlenmiyor (T vakası: 22.250 × 47,250112
 * = 1.051.314,99 iken 1.051.315 kabul gördü); ALIM'da ICE yalnız "LineExtensionAmount = TaxExclusiveAmount" istiyor.
 */
export const hesapKuraliTutuyor = (tutar: number, kur: number, karsilik: number): boolean =>
  kur > 0 && Number.isFinite(tutar) && Number.isFinite(karsilik) && kurus(tutar * kur) === kurus(karsilik);

/** Hesap kurunun ondalık sayısı (GİB paket v1.4 kural 25: en çok 10); edovizBuilder kuru bununla yazar. */
export { HESAP_KURU_ONDALIK };
const kuruYuvarla = (x: number): number => Math.round(x * 10 ** HESAP_KURU_ONDALIK) / 10 ** HESAP_KURU_ONDALIK;
const lira = (x: number): number => kurus(x) / 100;

/**
 * Belgenin hesap kuru (GİB PaymentExchangeRate, yönlü): SATIM döviz ÷ vergi hariç TL (v1.4 kural 54: vergi hariç × kur = döviz),
 * ALIM TL ÷ döviz (kural 56: ödenecek döviz × kur = TL). 10 ondalık: 1.280 USD / 59.912 TL'de 6 ondalık kur (0,021365) dövizi
 * 1.280,02 yazdırıyor, 10 ondalık (0,0213646682) 1.280,00 (ICE TEST 18.12.2026 A2/A3). Saf fonksiyon; tutar sıfırsa 0.
 */
export const hesapKuruHesapla = (
  alim: boolean,
  t: Pick<EDovizGirdi["tutar"], "lineExtensionAmount" | "taxExclusiveAmount" | "payableAmount">
): number => {
  const pay = Number(t.lineExtensionAmount);
  const payda = Number(alim ? t.payableAmount : t.taxExclusiveAmount);
  return pay > 0 && payda > 0 ? kuruYuvarla(pay / payda) : 0;
};

/**
 * KMV'nin ayrı yazımı (GİB paket v1.4, 14.12.2026 devrede; docs/EDOVIZ_KMV_V14_YOL_HARITASI.md K1–K4).
 *
 * Sağlayıcının görünümü kura dahil KMV'li satışta vergi hariç = vergi dahil = ödenecek = brüt TL yazıyor, KMV ayrıca; v1.4 kural 58
 * (vergi hariç + vergi = vergi dahil) bunu reddediyor (ICE TEST A1: "TaxInclusiveAmount (60032), TaxExclusiveAmount (60032) ile toplam
 * vergi tutarının (120.00) toplamına eşit olmalıdır"). KMV tutarın içindedir: vergi hariç = matrah = ödenecek − KMV, vergi dahil = ödenecek.
 * KMV ve ödenecek fişteki gibi kalır. Yalnız görünümün bu biçimi düzeltilir; başka tutarsızlık ön kontrolde durur.
 *
 * Hesap kuru her çağrıda düzeltilmiş tutardan yeniden hesaplanır (hesapKuruHesapla): kurdan hariç satışta eski kod dövizi ödenecek
 * TL'ye bölüyordu (1.280 USD → belgede 1.277,42). Gönderim anında da çağrılır: kuyruğa önceden yazılmış girdi de düzeltilmiş gider.
 * Düzeltilmiş girdiyi değiştirmez. Saf fonksiyon.
 */
export const edovizKmvDuzelt = (g: EDovizGirdi): EDovizGirdi => {
  const t = g.tutar;
  const alim = alimBelgesiMi(g.creditNoteTypeCode);
  const kmv = Number(t.vergiTutari) || 0;
  const odenecek = Number(t.payableAmount);
  let { taxExclusiveAmount, taxInclusiveAmount, vergiMatrahi } = t;
  let kmvKuraDahil = Boolean(t.kmvKuraDahil);
  const brutYazilmis =
    !alim &&
    kmv > 0 &&
    odenecek > kmv &&
    kurus(Number(taxExclusiveAmount)) === kurus(odenecek) &&
    kurus(Number(taxInclusiveAmount)) === kurus(odenecek);
  if (brutYazilmis) {
    taxExclusiveAmount = lira(odenecek - kmv);
    vergiMatrahi = taxExclusiveAmount;
    taxInclusiveAmount = lira(taxExclusiveAmount + kmv);
    kmvKuraDahil = true;
  }
  const tutar = { ...t, taxExclusiveAmount, taxInclusiveAmount, vergiMatrahi, ...(kmvKuraDahil ? { kmvKuraDahil } : {}) };
  return {
    ...g,
    // ICE basic gövdesindeki matrah (Alis_Satis_Bilgileri.Vergi_Matrah) da aynı değer
    alisSatis: brutYazilmis ? { ...g.alisSatis, vergiMatrah: vergiMatrahi } : g.alisSatis,
    tutar: { ...tutar, hesapKuru: hesapKuruHesapla(alim, tutar) },
  };
};

/**
 * 2.0'da belgeye yazılan TL / karşılık tutarları (LineExtension, TaxExclusive, TaxInclusive); 1.0 gövdesi kullanmaz.
 *
 * SATIM: karşılık (LineExtension, döviz) GİB örneğindeki gibi TL tutarın hesap kuruyla çevrilmiş hâlidir (kural 54). 6 ondalıklı kurla
 * döviz miktarı kuruşuna kadar geri üretilemiyordu (157.360 × 0,017794 = 2.800,06; ICE TEST "Hesaplanan: 2800.06384, LineExtensionAmount:
 * 2800" diye reddetti); v1.4'ün 10 ondalığıyla karşılık fişteki döviz miktarıdır. Satılan döviz miktarı Miktar / Doviz_Miktar'da aynen
 * kalır; TL tutarları değişmez.
 *
 * ALIM: fişin TL tutarları her zaman aynen yazılır (ICE alımda çarpımı denetlemiyor; 5. turda tam 1.051.315 TL kabul gördü).
 */
export const surum2Tutarlari = (g: EDovizGirdi): { karsilik: number; vergiHaric: number; vergiDahil: number } => {
  const t = g.tutar;
  const fistekiGibi = { karsilik: t.lineExtensionAmount, vergiHaric: t.taxExclusiveAmount, vergiDahil: t.taxInclusiveAmount };
  const kur = Number(t.hesapKuru);
  if (!(kur > 0) || alimBelgesiMi(g.creditNoteTypeCode)) return fistekiGibi;
  return { ...fistekiGibi, karsilik: kurus(t.taxExclusiveAmount * kur) / 100 };
};

/**
 * Yalnız-pasaport müşteri şimdilik gönderimi DURDURMAZ, günlüğe uyarı yazar (docs/EDOVIZ_SURUM2_YOL_HARITASI.md K7): GİB tam bir
 * TCKN/VKN istiyor, ICE'de denenmedi. Reddedildiği kesinleşirse bu sabit true yapılır. (Şahıs müessese için ICE basic gövdesi Person
 * üretmiyordu; 2.0 artık kendi UBL'imizle send_edoviz üzerinden gittiği için Person belgede — K11.)
 */
const TEST_BEKLEYEN_KURALLAR_DURDURUR = false;

const ondalikSayisi = (n: number): number => {
  const m = String(n).match(/\.(\d+)$/);
  return m ? m[1].length : 0;
};

/**
 * 2.0 ön kontrolü — GİB paket v1.4 şematronunun girdiden denetlenebilen kuralları. ICE'ye gitmeden çalışır;
 * hata varsa belge gönderilmez, numara yanmaz. Girdi gönderilecek hâliyle (edovizKmvDuzelt) denetlenir.
 */
export const edovizSurum2OnKontrol = (girdi: EDovizGirdi): { hatalar: string[]; uyarilar: string[] } => {
  const g = edovizKmvDuzelt(girdi);
  const hatalar: string[] = [];
  const uyarilar: string[] = [];
  const m = g.musteri;
  const kimlik = String(m.vknTckn || "").trim();
  if (!kimlik) {
    (TEST_BEKLEYEN_KURALLAR_DURDURUR ? hatalar : uyarilar).push(
      "Müşteride TCKN/VKN yok (yalnız pasaport); GİB 30.11.2026 kuralı tam bir TCKN ya da VKN istiyor."
    );
  } else if (!/^\d{10}$/.test(kimlik) && !/^\d{11}$/.test(kimlik)) {
    hatalar.push(`Müşteri kimlik numarası 11 haneli TCKN ya da 10 haneli VKN olmalı (fişteki: ${kimlik}).`);
  }
  if (/^\d{10}$/.test(kimlik) && !String(m.unvan || "").trim()) {
    hatalar.push("VKN'li müşteride unvan zorunlu; fişte müşteri unvanı boş.");
  }
  if (/^\d{11}$/.test(kimlik)) {
    if (!String(m.ad || "").trim() || !String(m.soyad || "").trim()) {
      hatalar.push("TCKN'li müşteride ad ve soyad zorunlu; fişte müşterinin adı veya soyadı boş.");
    }
    if (!/^[A-Z]{2}$/.test(String(m.uyruk || "").trim())) {
      hatalar.push("Müşterinin uyruğu boş. Döviz fişinde F8 Detay › Uyruk seçilmeli (GİB 30.11.2026 kuralı).");
    }
  }
  const ym = g.yetkiliMuessese;
  if (/^\d{11}$/.test(String(ym.vknTckn || "").trim())) {
    if (!String(ym.ad || "").trim() || !String(ym.soyad || "").trim()) {
      hatalar.push(
        "Müessese şahıs firması (11 haneli TCKN): GİB ad ve soyad istiyor. Firma Tanımları › Firma adı en az iki kelime (ad soyad) olmalı."
      );
    }
  }
  // Kıymetli maden belgesinde GİB PricingExchangeRate'e USD karşılığı değil birim fiyat yazılır (Teknik Kılavuz 1.3 §3.17);
  // USD gişe kuru yalnız döviz belgesinde gerekir.
  const maden = kiymetliMadenBelgesiMi(g);
  if (!maden && !(Number(g.tutar.usdKuru) > 0)) {
    hatalar.push("USD karşılık kuru hesaplanamadı (fişte USD gişe kuru yok); ICE e-Döviz belgesini bu bilgi olmadan kaydetmiyor.");
  }
  if (!String(g.odeme.yetkiliMuesseseDosyaNo || "").trim()) {
    hatalar.push("Yetkili Müessese Dosya No boş. Firma Tanımları › Dosya No (YMBS'deki dosya numarası) doldurulmalı.");
  }
  const kod = String(g.tutar.kod || "").trim();
  if (maden && !isGibKiymetliMadenKodu(kod)) {
    hatalar.push(
      `Kıymetli maden kodu ${kod || "(boş)"} GİB'in kodlarından değil (${KIYMETLI_MADEN_XML_KODLARI.map((k) => k.kod).join(", ")}). ` +
        "Para Tanımları › XML kodu bu kodlardan biri seçilmeli (gram altın: XAU_24G)."
    );
  } else if (!maden && !GIB_PARA_KODLARI.has(kod)) {
    hatalar.push(
      `Para kodu ${kod || "(boş)"} GİB'in kabul ettiği ISO 4217 kodlarından değil; e-Döviz belgesi bu kodla kesilemez. ` +
        "Kıymetli maden ise Para Tanımları › XML kodu GİB kodlarından biri seçilmeli (gram altın: XAU_24G)."
    );
  }
  const kur = Number(g.tutar.hesapKuru);
  if (!(kur > 0) || ondalikSayisi(kur) > HESAP_KURU_ONDALIK) {
    hatalar.push("Belgenin hesap kuru hesaplanamadı (tutarlar sıfır ya da eksik); fiş tutarları kontrol edilmeli.");
  }
  const { karsilik, vergiHaric, vergiDahil } = surum2Tutarlari(g);
  for (const [ad, v] of [
    ["Ödenecek tutar", g.tutar.payableAmount],
    ["Karşılık tutar", karsilik],
    ["Vergi hariç tutar", vergiHaric],
    ["Vergi dahil tutar", vergiDahil],
  ] as const) {
    if (ondalikSayisi(Number(v)) > 2) hatalar.push(`${ad} en çok 2 ondalık olabilir (${v}).`);
  }
  // ICE'nin gerçek denetimleri (TEST'te reddedildiği görüldü). SATIM'da karşılık bu kurla üretildiği için normalde kendiliğinden
  // tutar; bu satırlar bozuk/eksik veriyi (sıfır, NaN, tutarsız fiş) ICE'ye gitmeden yakalar. ALIM'da çarpım denetlenmez (ICE de denetlemiyor).
  const alim = alimBelgesiMi(g.creditNoteTypeCode);
  if (!alim && kur > 0 && !hesapKuraliTutuyor(vergiHaric, kur, karsilik)) {
    hatalar.push(`Belge tutarları kurla tutmuyor: ${vergiHaric} × ${kur} ≠ ${karsilik} (kuruş). Fişin döviz miktarı / TL tutarı kontrol edilmeli.`);
  }
  if (alim && kurus(karsilik) !== kurus(vergiHaric)) {
    hatalar.push(`Alım belgesinde TL karşılığı (${karsilik}) vergi hariç tutara (${vergiHaric}) eşit olmalı (ICE kuralı); fiş tutarları kontrol edilmeli.`);
  }
  // GİB v1.4 kural 58 (tüm belgeler) ve 60 (SATIM): KMV vergi hariç tutarın üstüne eklenir (edovizKmvDuzelt).
  const vergi = Number(g.tutar.vergiTutari) || 0;
  if (kurus(Number(vergiHaric) + vergi) !== kurus(Number(vergiDahil))) {
    hatalar.push(
      `Vergi hariç tutar (${vergiHaric}) + KMV (${vergi}) vergi dahil tutara (${vergiDahil}) eşit değil (GİB 14.12.2026 kuralı); fişin KMV'si ve TL tutarı kontrol edilmeli.`
    );
  }
  if (!alim && kurus(Number(g.tutar.payableAmount)) !== kurus(Number(vergiDahil))) {
    hatalar.push(`Satım belgesinde ödenecek tutar (${g.tutar.payableAmount}) vergi dahil tutara (${vergiDahil}) eşit olmalı (GİB kuralı); fiş tutarları kontrol edilmeli.`);
  }
  // Kıymetli maden SATIM: GİB kuru TL → maden yönünde (gram altında 0,0001576027 gibi), belgedeki maden miktarı TL × kur'dan gelir.
  // 10 ondalıkla fişteki miktarla aynı çıkar; sapma kalırsa durdurmaz, gerçek miktar belge notunda yazılıdır (edovizBuilder standartNotlar).
  if (maden && !alim && kur > 0 && Math.abs(karsilik - Number(g.tutar.miktar)) >= 0.005) {
    uyarilar.push(`Belgedeki maden miktarı ${karsilik}, fişte ${g.tutar.miktar} (GİB kur kuralı); belgenin görünümünde ve notunda fişteki miktar ve birim fiyat yazar.`);
  }
  return { hatalar, uyarilar };
};

/** 2.0 ön kontrolünün hatası: belge ICE'ye gitmedi, numara yanmadı. */
export class EDovizOnKontrolHatasi extends ApiError {
  constructor(public readonly hatalar: string[]) {
    super(HttpStatus.BAD_REQUEST, `e-Döviz belgesi ICE'ye gönderilmedi (GİB 30.11.2026 kuralları): ${hatalar.join(" ")}`);
  }
}

/**
 * Bu adrese gidecek gövde sürümünü seçer; 2.0 ise ön kontrolü çalıştırır (hata → EDovizOnKontrolHatasi).
 * Uyarılar günlüğe yazılır, gönderimi durdurmaz.
 */
export const edovizGonderimSurumu = async (config: IceConnectionConfig, girdi: EDovizGirdi): Promise<EDovizSurum> => {
  const { surum, kaynak } = await edovizSurumu(config.servisUrl);
  if (surum === 2) {
    const { hatalar, uyarilar } = edovizSurum2OnKontrol(girdi);
    if (uyarilar.length) logger.warn(`e-Döviz 2.0 ön kontrol uyarısı (${girdi.belgeNo}): ${uyarilar.join(" ")}`);
    if (hatalar.length) throw new EDovizOnKontrolHatasi(hatalar);
  }
  if (kaynak !== "WSDL") logger.info(`e-Döviz sürüm ${surum} (${kaynak}) — ${girdi.belgeNo}`);
  return surum;
};

/**
 * `preview_edoviz_basic` — belgeyi ICE'ye **göndermeden** önizler.
 *
 * Mali sonuç doğurmaz; okuma çağrısı sayıldığı için auth hatasında tekrar denenebilir.
 */
export const previewEDoviz = async (
  config: IceConnectionConfig,
  girdi: EDovizGirdi
): Promise<{ onizleme: string }> => {
  const surum = await edovizGonderimSurumu(config, girdi);
  // 2.0'da belge send_edoviz ile kendi UBL'imizle gider: kurulabildiği (ör. XSLT dosyası sunucuda var) burada, numara yanmadan denetlenir.
  // ICE'nin görsel önizlemesi basic gövdeyle alınır (send_edoviz'in önizleme ucu yok).
  if (surum === 2) edovizSurum2Ubl(girdi);
  const { data } = await callWithSession<any>(config, {
    method: "preview_edoviz_basic",
    buildInnerXml: (loginHeaderXml) => buildEDovizInnerXml(loginHeaderXml, girdi, surum),
    authHatasindaTekrarla: true,
  });

  const onizleme = typeof data === "string" ? data.trim() : '';
  if (!onizleme) {
    throw ApiError.unprocessable("ICE e-Döviz önizlemesi boş döndü; belge doğrulanamadı.");
  }
  // Servis hata metni de döndürebilir; her dolu metin başarılı önizleme değildir.
  const decoded = onizleme.replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const belge = /^(?:<!doctype\s+html|<html[\s/>]|%PDF-)/i.test(decoded) ||
    /^(?:<!doctype\s+html|<html[\s/>]|%PDF-)/i.test(Buffer.from(onizleme, 'base64').toString('utf8').trim());
  if (!belge) throw ApiError.unprocessable(`ICE e-Döviz önizlemesi doğrulanamadı: ${onizleme.slice(0, 1000)}`);
  return { onizleme };
};

/**
 * 2.0 belgesinin UBL'i (ubl/edovizBuilder.ts): send_edoviz ile gider; önizlemede de kurulabildiği denetlenir.
 * Girdi gönderim anında KMV / hesap kuru kuralından geçer (edovizKmvDuzelt): kuyruktaki eski girdi de v1.4'e uygun gider.
 */
export const edovizSurum2Ubl = (girdi: EDovizGirdi): string => {
  const g = edovizKmvDuzelt(girdi);
  return edovizUblXml(g, { alim: alimBelgesiMi(g.creditNoteTypeCode), tutarlar: surum2Tutarlari(g) });
};

/**
 * `send_edoviz` — 2.0 belgesini kendi ürettiğimiz UBL ile gönderir (K11). ICE TEST 23.11.2026: basic gövde şahıs müessesede Person
 * üretmiyordu; kendi UBL'imiz serializer + şema + şematron + kayıt adımlarından geçti (V1/V3/V4 "Başarı ile tamamlandı").
 * İçerik TEK kat Base64'tür (iki kat → "EDoviz Serializer Error … (1, 1)"). Cevap send_edoviz_basic ile aynı biçimdedir.
 *
 * ⚠️ Mali sonuç doğurur. Yazma çağrısıdır: auth hatasında otomatik tekrar KAPALI.
 */
const sendEDovizUbl = async (config: IceConnectionConfig, girdi: EDovizGirdi): Promise<IceEDovizSonucu> => {
  const ubl = edovizSurum2Ubl(girdi);
  const b64 = Buffer.from(ubl, "utf8").toString("base64");
  const { data } = await callWithSession<IceEDovizSonucu>(config, {
    method: "send_edoviz",
    buildInnerXml: (loginHeaderXml) =>
      `<sendEDovizRequest>${loginHeaderXml}<edoviz_creditnotes><base64BinaryCreditNote>` +
      `<edoviz_creditnote>${b64}</edoviz_creditnote></base64BinaryCreditNote></edoviz_creditnotes></sendEDovizRequest>`,
    authHatasindaTekrarla: false,
    timeoutMs: 120_000,
  });
  const sonuc = data || {};
  if (String(sonuc.success).toLowerCase() !== "true") {
    // XSLT eki (Base64) çok uzun olduğu için günlüğe çıkarılarak yazılır
    const ozet = ubl.replace(/(<cbc:EmbeddedDocumentBinaryObject[^>]*>)[^<]*/, "$1[xslt]");
    logger.warn(`ICE send_edoviz reddetti (${girdi.belgeNo}) → cevap: ${JSON.stringify(sonuc).slice(0, 1500)}`);
    logger.warn(`ICE send_edoviz reddedilen belge (${girdi.belgeNo}) → ${ozet.slice(0, 8000)}`);
  } else {
    logger.info(`ICE send_edoviz kabul (${girdi.belgeNo}, ${girdi.creditNoteTypeCode}, sürüm 2, istatistik=${girdi.istatistikNo ?? ""})`);
  }
  return sonuc;
};

/**
 * e-Döviz belgesini gönderir: 1.0'da `send_edoviz_basic`, 2.0'da `send_edoviz` + kendi UBL'imiz (sürüm ICE adresinin WSDL'inden).
 *
 * ⚠️ Mali sonuç doğurur. Yazma çağrısıdır: auth hatasında otomatik tekrar KAPALI.
 */
export const sendEDoviz = async (
  config: IceConnectionConfig,
  girdi: EDovizGirdi
): Promise<IceEDovizSonucu> => {
  let gonderilen = "";
  // Sürüm hazırlama anından farklı olabilir (ör. 30.11 gece yarısı ICE canlıyı güncelledi): kontrol burada da çalışır.
  const surum = await edovizGonderimSurumu(config, girdi);
  if (surum === 2) return sendEDovizUbl(config, girdi);
  const { data } = await callWithSession<IceEDovizSonucu>(config, {
    method: "send_edoviz_basic",
    buildInnerXml: (loginHeaderXml) => (gonderilen = buildEDovizInnerXml(loginHeaderXml, girdi, surum)),
    authHatasindaTekrarla: false,
    timeoutMs: 120_000,
  });
  const sonuc = data || {};
  // İş kuralı retleri SOAP fault değildir; istemci katmanı onları loglamaz. Hangi
  // gövdenin neden reddedildiğini görmek için ret durumunda istek ve cevap loglanır
  // (oturum anahtarları maskeli). Kabulde sadece özet yazılır.
  if (String(sonuc.success).toLowerCase() !== "true") {
    logger.warn(`ICE send_edoviz_basic reddetti (${girdi.belgeNo}) → cevap: ${JSON.stringify(sonuc).slice(0, 1500)}`);
    logger.warn(`ICE send_edoviz_basic reddedilen istek (${girdi.belgeNo}) → ${maskSensitive(gonderilen, 6000)}`);
  } else {
    logger.info(`ICE send_edoviz_basic kabul (${girdi.belgeNo}, ${girdi.creditNoteTypeCode}, sürüm ${surum}, istatistik=${girdi.istatistikNo ?? ""})`);
  }
  return sonuc;
};

const TR_ZAMAN = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});

/**
 * Türkiye yerel saati, bölge eki olmadan: `yyyy-MM-ddTHH:mm:ss`.
 * ICE `iptalTarihi`'nin gününü dizeden olduğu gibi okur, saat dilimini çevirmez (docs/EBELGE_IPTAL_YOL_HARITASI.md R1):
 * `toISOString()` (UTC) Türkiye'de 00:00–03:00 arası bir önceki günü verir ve iptal "belge tarihinden küçük" diye reddedilir.
 */
export const iceYerelZaman = (an: Date = new Date()): string => {
  const p: Record<string, string> = {};
  for (const x of TR_ZAMAN.formatToParts(an)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour === "24" ? "00" : p.hour}:${p.minute}:${p.second}`;
};

/**
 * e-Döviz iptal tarihi. `gun` (YYYY-AA-GG, Türkiye günü) verilmezse ya da bugün / ileri bir günse şimdiki Türkiye saati
 * gider; ICE ileri tarihi reddetmiyor (R12), uygulama hiçbir zaman ileri tarih göndermez. Geçmiş gün (gönderilmemiş
 * iptal fişin iptal günü, K4) öğlen saatiyle gider; ICE geçmiş tarihi belge gününden önce değilse kabul ediyor (R13).
 */
export const edovizIptalTarihi = (gun?: string | null, an: Date = new Date()): string => {
  const simdi = iceYerelZaman(an);
  const g = String(gun ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(g) && g < simdi.slice(0, 10) ? `${g}T12:00:00` : simdi;
};

/** `Get_EDoviz_Status` kaydı belgenin iptal edildiğini söylüyor mu: REPORT_STATUS "İPTAL EDİLDİ" (R4, R14). */
export const edovizIptalKaydiMi = (kayit: any): boolean =>
  /[İI]PTAL/i.test(`${kayit?.REPORT_STATUS ?? ""} ${kayit?.REPORT_STATUS_DESCRIPTION ?? ""} ${kayit?.STATUS ?? ""}`);

/**
 * Belgenin ICE'deki iptal durumu (ETTN ile): IPTAL = iptal edilmiş, ACIK = belge var ve iptal edilmemiş, YOK = ICE belgeyi
 * tanımıyor. "Kullanıcıya ait böyle bir belge bulunamadı." cevabı hem var olmayan hem **zaten iptal edilmiş** belgede
 * gelir (R5, R9); iptalin kaderi bununla kesinleşir. Sorgu hatası fırlatılır (çağıran belirsiz sayar).
 */
export const edovizIptalDurumu = async (config: IceConnectionConfig, uuid: string): Promise<"IPTAL" | "ACIK" | "YOK"> =>
  (await edovizBelgeDurumu(config, uuid)).durum;

/**
 * `edovizIptalDurumu` + ICE'nin bu ETTN için tuttuğu belge numarası (`ID`). İptal numarayla gider (`send_edoviz_iptal`),
 * bu yüzden bu programın giden kaydı olmayan (eski programla gönderilmiş) belgede numara ETTN'den doğrulanır (K15).
 */
export const edovizBelgeDurumu = async (
  config: IceConnectionConfig,
  uuid: string
): Promise<{ durum: "IPTAL" | "ACIK" | "YOK"; belgeNo: string }> => {
  const kayitlar = await getEDovizStatus(config, [uuid]);
  const k = kayitlar.find((r) => String(r?.UUID || "").toLowerCase() === uuid.toLowerCase()) || (kayitlar.length === 1 ? kayitlar[0] : undefined);
  if (!k) return { durum: "YOK", belgeNo: "" };
  return { durum: edovizIptalKaydiMi(k) ? "IPTAL" : "ACIK", belgeNo: String(k?.ID ?? "").trim() };
};

/**
 * `send_edoviz_iptal` — gönderilmiş e-Döviz belgesini iptal eder.
 * `iptalTarihi` Türkiye yerel saatiyle verilir (`edovizIptalTarihi`).
 *
 * ⚠️ Mali sonuç doğurur.
 */
export const sendEDovizIptal = async (
  config: IceConnectionConfig,
  belgeNo: string,
  iptalTarihi: string
): Promise<{ basarili: boolean; mesaj: string }> => {
  const { data } = await callWithSession<any>(config, {
    method: "send_edoviz_iptal",
    buildInnerXml: (loginHeaderXml) =>
      `<sendEDovizRequest>` +
      loginHeaderXml +
      alan("belgeNo", belgeNo) +
      alan("iptalTarihi", iptalTarihi) +
      `</sendEDovizRequest>`,
    authHatasindaTekrarla: false,
    timeoutMs: 120_000,
  });
  return {
    basarili: String(data?.success).toLowerCase() === "true",
    mesaj: data?.response_message ? String(data.response_message) : "",
  };
};

/**
 * `Get_EDoviz_Status` — UUID listesinin ICE'deki durumunu sorgular.
 *
 * Belirsiz kalan gönderimlerde yeniden göndermeden önce buraya bakılır.
 */
export const getEDovizStatus = async (
  config: IceConnectionConfig,
  uuidListesi: string[]
): Promise<any[]> => {
  const { data } = await callWithSession<any>(config, {
    method: "Get_EDoviz_Status",
    buildInnerXml: (loginHeaderXml) =>
      `<Get_EDoviz_Status_Request>` +
      loginHeaderXml +
      `<UUID_List>${uuidListesi.map((u) => alan("string", u)).join("")}</UUID_List>` +
      `</Get_EDoviz_Status_Request>`,
    authHatasindaTekrarla: true,
  });
  // Boş SOAP Result, bu UUID için kayıt olmadığını belirtir. Beklenmeyen veya
  // hata içeren cevapların "kayıt yok" kabul edilmesi tekrar gönderime yol açar.
  // Durum cevabının ham hâli loglanır: isSuccecss/STATUS alanlarının ICE'de ne
  // anlama geldiği belgelenmemiş; filtre kararı bu kayıtlara bakılarak doğrulanır.
  logger.info(`ICE Get_EDoviz_Status ham cevap (${uuidListesi.join(",")}) → ${data === '' ? '<boş>' : JSON.stringify(data).slice(0, 1500)}`);
  if (data === '') return [];
  const kayit = data?.Get_EDoviz_Status_Response;
  if (kayit === undefined || kayit === null) throw ApiError.conflict('ICE e-Döviz durum yanıtı doğrulanamadı. Gönderim durduruldu.');
  if (kayit === '') return [];
  // ICE, tanımadığı UUID'yi de kayıt olarak geri döndürüyor: UUID alanı istekten
  // yankılanıyor, `isSuccecss` false ve durum alanları boş kalıyor. Kaydın varlığını
  // "belge mevcut" saymak hiç gönderilmemiş belgeyi kilitler; bu yüzden yalnızca
  // isSuccecss doğru olan ya da bir durum bilgisi taşıyan kayıtlar gerçek sayılır.
  const dolu = (v: any) => String(v ?? '').trim() !== '';
  return (Array.isArray(kayit) ? kayit : [kayit]).filter(
    (k) => String(k?.isSuccecss).toLowerCase() === 'true' || dolu(k?.STATUS) || dolu(k?.STATUS_DESCRIPTION),
  );
};

/**
 * `GetEDoviz_XML_PDF` — gönderilmiş belgenin XML/PDF çıktısı.
 */
export const getEDovizCikti = async (
  config: IceConnectionConfig,
  ettn: string,
  secenekler: { pdf?: boolean; xml?: boolean } = { pdf: true }
): Promise<{ xml: string | null; pdf: Buffer | null; mesaj: string }> => {
  const { data } = await callWithSession<any>(config, {
    method: "GetEDoviz_XML_PDF",
    buildInnerXml: (loginHeaderXml) =>
      `<GetEDoviz_XML_PDF>` +
      loginHeaderXml +
      alan("ETTN", ettn) +
      `<get_pdf>${secenekler.pdf ? "true" : "false"}</get_pdf>` +
      `<get_xml>${secenekler.xml ? "true" : "false"}</get_xml>` +
      `</GetEDoviz_XML_PDF>`,
    authHatasindaTekrarla: true,
    timeoutMs: 120_000,
  });

  const pdfBase64 = data?.edoviz_pdf ? String(data.edoviz_pdf) : "";
  return {
    xml: data?.edoviz_xml ? String(data.edoviz_xml) : null,
    pdf: pdfBase64 ? Buffer.from(pdfBase64, "base64") : null,
    mesaj: data?.response_message ? String(data.response_message) : "",
  };
};

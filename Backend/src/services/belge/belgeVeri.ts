import { tutarYaziyla } from "../ebelgeKaynakPdf.js";
import { gibKiymetliMadenKodu, isKiymetliMadenIslem, isKiymetliMadenXmlKodu } from "./kiymetliMaden.js";
import { belgeTlKuru, edovizMusteriKimligi, isimBeyanEdilmemisMi, usdKarsilikKuru } from "./edovizMusteri.js";

/**
 * Döviz fişinden (VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI + VODVZ_E_DOVIZ_BELGESI_XSLT satırı)
 * şablon motorunun kullanacağı düz veri nesnesini kurar.
 *
 * `dovizGirdisi` (ebelgeKaynak.service.ts) ICE'ye gönderim için katı doğrulama yapar ve
 * eksik kimlik/istatistikte hata fırlatır. Belge önizlemesinde ise eksik alan boş
 * basılmalı, çıktı yine üretilmelidir; bu yüzden burada **toleranslı** bir eşleme vardır.
 * Alan adları görünüm kolonlarıyla birebirdir (bkz. dovizGirdisi).
 */

export interface BelgeTaraf {
  unvan: string; adSoyad: string; adres: string; ilce: string; sehir: string; ulke: string;
  telefon: string; eposta: string; vergiDairesi: string;
  kimlikNo: string; kimlikEtiketi: "VKN" | "TCKN" | ""; vkn: string;
  pasaportNo: string; musteriTuru: string; ticaretSicilNo: string;
}

export interface BelgeVerisi {
  kod: string; belgeNo: string; ettn: string; fisId: number; fisTipi: 0 | 1;
  satim: boolean; tipAdi: "ALIM" | "SATIM"; islemEtiketi: string; urunEtiketi: string;
  tarih: string; saat: string; dosyaNo: string; istatistikNo: string; senaryo: string; vezne: string;
  firma: BelgeTaraf; musteri: BelgeTaraf;
  tutar: { miktar: number; kod: string; kur: number; usdKuru: number; usdKarsiligi: number; tl: number; bsmv: number; net: number; yaziyla: string };
  aciklama?: string; aciklamaVar?: boolean;
  onizleme: boolean; iptal: boolean; hesapVkn: string; erisimAdresi: string; qrBuyuk: string; qrKucuk: string;
}

const temiz = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const sayi = (v: unknown, varsayilan = 0) => { const n = Number(v); return Number.isFinite(n) ? n : varsayilan; };

const tarihYaz = (v: unknown) => {
  const d = v ? new Date(v as any) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("tr-TR", { timeZone: "Europe/Istanbul" }).replace(/\./g, "-") : "";
};
const saatYaz = (v: unknown) => {
  const d = v ? new Date(v as any) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString("tr-TR", { timeZone: "Europe/Istanbul", hour12: false }) : "";
};

function kimlikEtiketi(no: string): "VKN" | "TCKN" | "" {
  return no.length === 11 ? "TCKN" : no.length === 10 ? "VKN" : "";
}

export interface BelgeVeriSecenek {
  /** ICE hesabının VKN'si (e-Belge ayarı). Erişim adresi ve büyük QR için. */
  hesapVkn?: string;
  /** Firma tanımındaki Yetkili Müessese Dosya No. */
  dosyaNo?: string;
  /** Belge ICE'ye gönderilip kabul edilmemişse true → filigran basılır. */
  onizleme: boolean;
}

export function fisBelgeVerisi(b: Record<string, any>, kod: string, s: BelgeVeriSecenek): BelgeVerisi {
  const fisTipi: 0 | 1 = Number(b.FIS_TIPI) === 1 ? 1 : 0;
  const satim = fisTipi === 1;
  const belgeNo = temiz(b.BELGE_NO || b.ID).toUpperCase();
  const ettn = temiz(b.ETTN || b.UUID);

  const firmaVkn = temiz(s.hesapVkn) || temiz(b.Supplier_PartyIdentification);
  const firma: BelgeTaraf = {
    unvan: temiz(b.Supplier_PartyName), adSoyad: "",
    adres: temiz(b.Supplier_StreetName), ilce: temiz(b.Supplier_CitySubdivisionName), sehir: temiz(b.Supplier_CityName),
    ulke: temiz(b.Supplier_CountryName) || "Türkiye",
    telefon: temiz(b.Supplier_Telephone), eposta: temiz(b.Supplier_EMail), vergiDairesi: temiz(b.Supplier_TaxSchemeName),
    kimlikNo: firmaVkn, kimlikEtiketi: kimlikEtiketi(firmaVkn) || "VKN", vkn: firmaVkn,
    pasaportNo: "", musteriTuru: "", ticaretSicilNo: temiz(b.TICARET_SICIL_NO),
  };

  // Müşteri ICE'ye giden belgeyle aynı kuralla kurulur (edovizMusteri.ts, bkz. dovizGirdisi): görünümün tür etiketi
  // (GERCEKKISI/TUZELKISI) kimlik sayılmaz; kimliği beyan edilmemiş müşteri TCKN 11111111111, "İSİM BEYAN EDİLMEMİŞTİR",
  // müessesenin adresi ve TR uyrukla tamamlanır — önizleme, gönderilecek belgeyi gösterir.
  const mk = edovizMusteriKimligi(b);
  const musteriKimlik = mk.vknTckn;
  const pasaport = mk.pasaportNo;
  const adSoyad = [mk.ad, mk.soyad].filter(Boolean).join(" ");
  const musteri: BelgeTaraf = {
    unvan: mk.unvan, adSoyad: adSoyad && adSoyad !== mk.unvan && !isimBeyanEdilmemisMi(mk.unvan) ? adSoyad : "",
    adres: mk.adres, ilce: mk.ilce, sehir: mk.sehir, ulke: mk.ulke,
    telefon: temiz(b.Customer_Telephone), eposta: temiz(b.Customer_ElectronicMail), vergiDairesi: temiz(b.Customer_TaxSchemeName),
    kimlikNo: musteriKimlik, kimlikEtiketi: kimlikEtiketi(musteriKimlik), vkn: musteriKimlik,
    pasaportNo: pasaport, musteriTuru: mk.musteriTuru,
    ticaretSicilNo: "",
  };

  const miktar = sayi(b.MIKTAR);
  // Görünümün nominal kuru: ICE girdisindeki tlKarsilikKuru ile aynı kaynak (dovizGirdisi)
  const nominalKur = sayi(b.TL_KARSILIK_KURU ?? b.KUR);
  // XSLT görünümü yoksa fişin kendi tutarlarına düşülür (FIS_* kolonları fisDetay'dan gelir).
  const net = sayi(b.TaxInclusiveAmount ?? b.PayableAmount ?? b.FIS_ODEME_TUTARI ?? b.FIS_TOPLAM_TUTAR);
  // TL karşılığı GİB CreditNote düzenine göre: ALIM'da LineExtensionAmount TL'dir; SATIM'da LineExtensionAmount satılan
  // döviz miktarıdır (görünümde 6.795/6.795 satımda MIKTAR'a eşit), TL tutarı TaxExclusiveAmount'tadır.
  const tlGorunum = sayi((satim ? b.TaxExclusiveAmount : b.LineExtensionAmount) ?? b.PayableAmount ?? b.FIS_TOPLAM_TUTAR ?? net);
  const bsmv = sayi(b.TaxAmount ?? b.BMV);
  // KMV kura dahil satış (GİB paket v1.4, ice.edoviz.ts edovizKmvDuzelt ile aynı kural): görünüm vergi hariç = vergi dahil = brüt yazıyor;
  // ICE'ye giden belgede TL karşılığı ödenecek − KMV (1.280 USD / 60.032 TL, KMV 120 → 59.912). Önizleme aynısını gösterir.
  const kuraDahil = satim && bsmv > 0 && net > bsmv && Math.round(tlGorunum * 100) === Math.round(net * 100);
  const tl = kuraDahil ? Math.round((net - bsmv) * 100) / 100 : tlGorunum;
  const xmlParaKodu = temiz(b.XML_PARA_KODU || b.CurrencyCode).toUpperCase();
  const hamKod = temiz(b.PARA_KODU || b.CurrencyCode);
  // ICE'ye giden belgeyle aynı kod (dovizGirdisi): gram altın AUX / GLD → XAU_24G, EKIYMETLIMADENBELGE
  const gibMadenKodu = gibKiymetliMadenKodu(xmlParaKodu, hamKod);
  const efektifKod = gibMadenKodu || (isKiymetliMadenXmlKodu(xmlParaKodu) ? xmlParaKodu : hamKod);
  const isKiymetliMaden = Boolean(gibMadenKodu) || isKiymetliMadenIslem({
    xmlParaKodu,
    paraKodu: efektifKod,
    belgeNo,
    profileId: b.ProfileId,
  });
  const aciklama = isKiymetliMaden ? temiz(b.PARA_ADI || b.ACIKLAMA) : temiz(b.ACIKLAMA);
  // Uygulanan kur: ICE'ye giden belgeyle aynı (edovizMusteri.belgeTlKuru; GİB kuralı miktar × kur = TL karşılığı, XSLT
  // "Uygulanan Kur" diye basar). Nominal kur tutarla tutmuyorsa (ör. DAA2026000020441: kur kuruş sayısı 0 olan firmada
  // 2.000 EUR, kur 55 kaydedilmiş, TL karşılığı 109.200) belgedeki kur TL karşılığı ÷ miktar = 54,60'tır.
  // Kura dahil KMV'de GİB görünümü gibi TL karşılığı ÷ miktar (KMV'siz kur, 46,90 → 46,81); USD karşılığı ICE girdisi gibi fişin kurundan.
  const fisKuru = belgeTlKuru(nominalKur, miktar, tlGorunum);
  const kur = kuraDahil && miktar > 0 ? Math.round((tl / miktar) * 1e6) / 1e6 : belgeTlKuru(nominalKur, miktar, tl);
  // USD karşılık kuru ICE girdisiyle aynı formül (edovizMusteri.usdKarsilikKuru: belge kuru ÷ fişin USD gişe kuru; USD'de 1).
  // Görünümün PricingExchangeRate'i kullanılmaz: kur kuruş sayısıyla yuvarlanıyor (EUR paritesi 1 → 2.000 EUR "2.000 USD").
  // Gişe kuru gelmeyen veride (şablon örneği) açık DOLAR_KARSILIK_KURU kolonu kullanılır.
  const giseUsd = sayi(b.FIS_GISE_USD_KURU);
  const usdKuru = giseUsd > 0 || temiz(efektifKod).toUpperCase() === "USD"
    ? usdKarsilikKuru(efektifKod, fisKuru, giseUsd)
    : sayi(b.DOLAR_KARSILIK_KURU);
  const tutar = {
    miktar, kod: efektifKod, kur, usdKuru,
    usdKarsiligi: Math.round(miktar * usdKuru * 100) / 100,
    tl, bsmv, net, yaziyla: tutarYaziyla(net),
  };

  const tarihKaynak = b.IssueDate || b.TARIH;
  const hesapVkn = temiz(s.hesapVkn) || firmaVkn;
  const erisimAdresi = ettn && hesapVkn ? `http://ebelge.iceteknoloji.com.tr/edoviz/ettn/${hesapVkn}/${ettn}` : "";
  const tipAdi = satim ? "SATIM" : "ALIM";

  // Büyük QR (yönetici kararı G1): belgeyi tanımlayan özet. ICE'nin resmî QR'ı gönderilmiş belgede ICE PDF'inden gelir.
  const qrBuyuk = JSON.stringify({
    belgeNo, tip: tipAdi, tarih: tarihYaz(tarihKaynak), vkn: hesapVkn,
    musteri: musteriKimlik || pasaport || musteri.musteriTuru,
    doviz: `${tutar.miktar} ${tutar.kod}`, kur, tutar: net, ettn: ettn || null,
  });

  return {
    kod, belgeNo, ettn, fisId: Number(b.BELGE_ID ?? b.FIS_ID) || 0, fisTipi, satim, tipAdi,
    islemEtiketi: satim ? "SATILAN" : "SATIN ALINAN",
    urunEtiketi: satim ? "Satılan Ürün" : "Satın Alınan Ürün",
    tarih: tarihYaz(tarihKaynak), saat: saatYaz(b.IssueTime || b.TARIH),
    dosyaNo: temiz(s.dosyaNo), istatistikNo: temiz(b.ISTATISTIK_NO || b.ISTATISTIK_KOD),
    senaryo: isKiymetliMaden ? "EKIYMETLIMADENBELGE" : (temiz(b.ProfileId) || "EDOVIZBELGE"), vezne: temiz(b.VEZNE_KODU || b.FIS_VEZNE_KODU),
    firma, musteri, tutar,
    aciklama, aciklamaVar: Boolean(aciklama && isKiymetliMaden),
    onizleme: s.onizleme, iptal: Number(b.IPTAL || 0) !== 0, hesapVkn, erisimAdresi,
    qrBuyuk, qrKucuk: erisimAdresi,
  };
}

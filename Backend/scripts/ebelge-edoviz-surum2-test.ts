/**
 * Çevrimdışı test: e-Döviz 2.0 (GİB paket v1.3, 30.11.2026) — docs/EDOVIZ_SURUM2_YOL_HARITASI.md
 *
 * - Sürüm seçimi: ICE WSDL'i (canlı 09.09.2026 = 1, test 20.11.2026 = 2), ortam anahtarı, tarih yedeği, önbellek.
 * - 2.0 gövdesi ICE TEST WSDL'indeki sequence sırasına ve zorunlu alanlara uyar; enum değerleri WSDL'de var.
 * - 1.0 gövdesinde 2.0 alanı yok, 2.0 gövdesinde 1.0'a özgü ödeme alanları yok.
 * - Fişten alanlar: uyruk, yönlü kur, ödeme yöntemleri (banka → havale), e-Belge Not.
 * - Ön kontrol: durduran kurallar ve yalnız uyarı yazan kurallar; GİB hesap kuralı.
 *
 * Çalıştırma: Backend klasöründe `node node_modules/tsx/dist/cli.mjs scripts/ebelge-edoviz-surum2-test.ts`
 */
import assert from "node:assert/strict";
import { test, beforeEach } from "node:test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sql from "mssql";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import {
  buildEDovizInnerXml,
  edovizSurum2Ubl,
  sendEDoviz,
  surum2Tutarlari,
  edovizSurum2OnKontrol,
  hesapKuraliTutuyor,
  edovizKmvDuzelt,
  EDovizGirdi,
} from "../src/services/ice/ice.edoviz.js";
import {
  EDOVIZ_SURUM2_BASLANGIC,
  edovizSurumOnbellekTemizle,
  edovizSurumu,
  tarihEDovizSurumu,
  wsdlEDovizSurumu,
} from "../src/services/ice/ice.edovizSurum.js";
import { dovizGirdisi } from "../src/services/ebelgeKaynak.service.js";
import { edovizMusteriKimligi } from "../src/services/belge/edovizMusteri.js";
import { fisBelgeVerisi } from "../src/services/belge/belgeVeri.js";

(sql.ConnectionPool.prototype as any).connect = () => {
  throw new Error("TEST: gerçek SQL yasak");
};
globalThis.fetch = (async () => {
  throw new Error("TEST: ağ yasak");
}) as any;

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const WSDL_CANLI = fs.readFileSync(path.join(KOK, "docs/ice/integration-2026-09-09.wsdl"), "utf8");
const WSDL_TEST = fs.readFileSync(path.join(KOK, "docs/ice/integration-test-2026-11-20.wsdl"), "utf8");
const ICE_CANLI = "https://integration.iceteknoloji.com.tr/integration.asmx";
const ICE_TEST = "https://integrationtest.iceteknoloji.com.tr/integration.asmx";

/* ---------- WSDL yardımcıları ---------- */

interface WsdlAlan {
  ad: string;
  zorunlu: boolean;
  tip: string;
}
/** complexType'ın sequence alanları (sıra, minOccurs, tip). */
const sequence = (wsdl: string, tip: string): WsdlAlan[] => {
  const m = wsdl.match(new RegExp(`<s:complexType name="${tip}">\\s*<s:sequence>([\\s\\S]*?)</s:sequence>`));
  assert.ok(m, `WSDL'de ${tip} yok`);
  return [...m[1].matchAll(/<s:element minOccurs="(\d)" maxOccurs="[^"]+" name="([^"]+)" type="([^"]+)"/g)].map((x) => ({
    ad: x[2],
    zorunlu: x[1] === "1",
    tip: x[3],
  }));
};
const enumDegerleri = (wsdl: string, tip: string): string[] => {
  const m = wsdl.match(new RegExp(`<s:simpleType name="${tip}">([\\s\\S]*?)</s:simpleType>`));
  assert.ok(m, `WSDL'de ${tip} yok`);
  return [...m[1].matchAll(/<s:enumeration value="([^"]+)"/g)].map((x) => x[1]);
};

const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: true, parseTagValue: false, trimValues: true });
type Dugum = Record<string, any>;
const adi = (d: Dugum) => Object.keys(d).find((k) => k !== ":@")!;
const cocuklar = (d: Dugum): Dugum[] => (Array.isArray(d[adi(d)]) ? d[adi(d)] : []);
const metinDegeri = (d: Dugum): string => String(cocuklar(d).find((c) => "#text" in c)?.["#text"] ?? "");

/** Blok WSDL sırasına uyuyor mu; zorunlular var mı (haric: bilinçli olarak yazılmayanlar). */
const blokDenetle = (wsdl: string, dugum: Dugum, tip: string, haric: string[] = []) => {
  const alanlar = sequence(wsdl, tip);
  const sira = alanlar.map((a) => a.ad);
  const gelen = cocuklar(dugum).map(adi);
  let onceki = -1;
  for (const ad of gelen) {
    const i = sira.indexOf(ad);
    assert.ok(i >= 0, `${tip}: WSDL'de olmayan alan ${ad}`);
    assert.ok(i > onceki, `${tip}: ${ad} sırası bozuk (${gelen.join(",")})`);
    onceki = i;
  }
  for (const a of alanlar) {
    if (a.zorunlu && !haric.includes(a.ad)) assert.ok(gelen.includes(a.ad), `${tip}: zorunlu ${a.ad} yok`);
  }
  // decimal alanlar sayı, enum alanlar WSDL değeri
  for (const c of cocuklar(dugum)) {
    const a = alanlar.find((x) => x.ad === adi(c))!;
    const v = metinDegeri(c);
    if (a.tip === "s:decimal") assert.ok(/^-?\d+(\.\d+)?$/.test(v), `${tip}.${a.ad} sayı değil: "${v}"`);
    if (a.tip === "tns:Odeme_Yontemleri") assert.ok(enumDegerleri(wsdl, "Odeme_Yontemleri").includes(v), `${a.ad}=${v} WSDL enum'unda yok`);
  }
};

/* ---------- Örnek girdiler (YENI_R2026 görünüm satırlarından) ---------- */

const ortakBaslik = {
  IPTAL: 0, E_BELGE_DURUMU: 0, E_BELGE_HATA_ACIKLAMASI: "", ETTN: "",
  ProfileId: "EDOVIZBELGE",
  Supplier_PartyIdentification: "1234567890", Supplier_PartyName: "Test Döviz", Supplier_CityName: "Antalya",
  Customer_PartyIdentification: "12345678901", Customer_PartyIdentification_ID: "12345678901",
  Customer_PartyIdentification_PassportID: "",
  Customer_Person_FirstName: "Ayşe", Customer_Person_FamilyName: "Yılmaz", Customer_Person_NationalityID: "TR",
  Customer_CountryName: "Türkiye", VEZNE_KODU: "vezne02", KOMISYON: 0, BMV: 0, FIS_GISE_USD_KURU: 51.2,
  IssueDate: "2026-11-30T00:00:00.000Z", IssueTime: "2026-11-30T10:15:00.000Z", TARIH: "2026-11-30T10:15:00.000Z",
};
/** ALIM: 100 GBP × 65,5 (görünüm: Payable döviz, LineExtension TL) */
const alimBaslik = (ek: Record<string, any> = {}) => ({
  ...ortakBaslik, BELGE_ID: 26049, FIS_TIPI: 0, BELGE_NO: "DAA2026000019678", ID: "DAA2026000019678",
  CreditNoteTypeCode: "ALIM", PARA_KODU: "GBP", MIKTAR: 100, KUR: 65.5, PaymentExchangeRate: 65.5,
  PayableAmount: 100, PayableAmountCurrency: "GBP", LineExtensionAmount: 6550, LineExtensionAmountCurrency: "TRY",
  TaxExclusiveAmount: 6550, TaxInclusiveAmount: 6550, TaxAmount: 0, TaxPercent: 0, TaxableAmount: 0,
  ISTATISTIK_KOD: "9249", ISTATISTIK_FIS_TIPI: 0, FIS_BANKA_HESABI_ID: null, FIS_E_BELGE_NOT: null,
  ...ek,
});
/** SATIM: 2.800 EUR × 56,2 (görünüm: Payable TL, LineExtension döviz) */
const satimBaslik = (ek: Record<string, any> = {}) => ({
  ...ortakBaslik, BELGE_ID: 26096, FIS_TIPI: 1, BELGE_NO: "DSS2026000007117", ID: "DSS2026000007117",
  CreditNoteTypeCode: "SATIM", PARA_KODU: "EUR", MIKTAR: 2800, KUR: 56.2, PaymentExchangeRate: 0.0177935943060498,
  PayableAmount: 157360, PayableAmountCurrency: "TRY", LineExtensionAmount: 2800, LineExtensionAmountCurrency: "EUR",
  TaxExclusiveAmount: 157360, TaxInclusiveAmount: 157360, TaxAmount: 314, TaxPercent: 0.2, TaxableAmount: 157360,
  ISTATISTIK_KOD: "10285", ISTATISTIK_FIS_TIPI: 1, FIS_BANKA_HESABI_ID: null, FIS_E_BELGE_NOT: null,
  ...ek,
});
const gonderici = { vknTckn: "1234567890", dosyaNo: "B2560" };
const girdi = (b: any): EDovizGirdi => dovizGirdisi({ baslik: b }, gonderici);
const LOGIN = "<Login_Request_Header><Session_ID>x</Session_ID><IP_Number>1</IP_Number><Security_Key>y</Security_Key></Login_Request_Header>";
const govde = (g: EDovizGirdi, surum: 1 | 2): Dugum => {
  const kok = parser.parse(buildEDovizInnerXml(LOGIN, g, surum))[0];
  assert.equal(adi(kok), "_eDovizBelge");
  return kok;
};
const blok = (kok: Dugum, ad: string): Dugum => {
  const d = cocuklar(kok).find((c) => adi(c) === ad);
  assert.ok(d, `${ad} bloğu yok`);
  return d!;
};
const deger = (kok: Dugum, blokAdi: string, alan: string): string => {
  const d = cocuklar(blok(kok, blokAdi)).find((c) => adi(c) === alan);
  return d ? metinDegeri(d) : "<yok>";
};

beforeEach(() => edovizSurumOnbellekTemizle());

/* ---------- Sürüm seçimi ---------- */

test("WSDL'den sürüm: canlı 09.09.2026 = 1, ICE test 20.11.2026 = 2, tanınmayan = null", () => {
  assert.equal(wsdlEDovizSurumu(WSDL_CANLI), 1);
  assert.equal(wsdlEDovizSurumu(WSDL_TEST), 2);
  assert.equal(wsdlEDovizSurumu("<definitions/>"), null);
  assert.equal(wsdlEDovizSurumu(""), null);
});

test("Tarih yedeği: 30.11.2026 00:00 (TR) ve sonrası 2, öncesi 1", () => {
  assert.equal(EDOVIZ_SURUM2_BASLANGIC, new Date("2026-11-30T00:00:00+03:00").getTime());
  assert.equal(tarihEDovizSurumu(new Date("2026-11-29T23:59:59+03:00").getTime()), 1);
  assert.equal(tarihEDovizSurumu(new Date("2026-11-30T00:00:00+03:00").getTime()), 2);
});

test("edovizSurumu: ortam anahtarı > WSDL > tarih; önbellek; ICE dışı adres reddedilir", async () => {
  let okuma = 0;
  const okuyucu = (wsdl: string) => async (adres: string) => {
    okuma++;
    assert.match(adres, /\?WSDL$/);
    return wsdl;
  };
  assert.deepEqual(await edovizSurumu(ICE_TEST, { ortam: "1", okuyucu: okuyucu(WSDL_TEST) }), { surum: 1, kaynak: "ENV" });
  assert.equal(okuma, 0, "ortam anahtarında WSDL okunmaz");

  assert.deepEqual(await edovizSurumu(ICE_TEST, { ortam: "", okuyucu: okuyucu(WSDL_TEST) }), { surum: 2, kaynak: "WSDL" });
  assert.deepEqual(await edovizSurumu(ICE_TEST, { ortam: "", okuyucu: okuyucu(WSDL_TEST) }), { surum: 2, kaynak: "WSDL" });
  assert.equal(okuma, 1, "aynı adres önbellekten");
  assert.deepEqual(await edovizSurumu(ICE_CANLI, { ortam: "", okuyucu: okuyucu(WSDL_CANLI) }), { surum: 1, kaynak: "WSDL" });
  assert.equal(okuma, 2, "farklı adres ayrı okunur");

  edovizSurumOnbellekTemizle();
  const bozuk = async () => {
    throw new Error("zaman aşımı");
  };
  const once = new Date("2026-11-25T12:00:00+03:00").getTime();
  const sonra = new Date("2026-11-30T09:00:00+03:00").getTime();
  assert.deepEqual(await edovizSurumu(ICE_CANLI, { ortam: "", okuyucu: bozuk, simdi: once }), { surum: 1, kaynak: "TARIH" });
  edovizSurumOnbellekTemizle();
  assert.deepEqual(await edovizSurumu(ICE_CANLI, { ortam: "", okuyucu: bozuk, simdi: sonra }), { surum: 2, kaynak: "TARIH" });

  await assert.rejects(edovizSurumu("https://ornek.com/integration.asmx", { ortam: "" }), /iceteknoloji/);
  await assert.rejects(edovizSurumu("http://integration.iceteknoloji.com.tr/integration.asmx", { ortam: "" }), /https/);
});

/* ---------- Gövde ---------- */

test("2.0 gövdesi ICE TEST WSDL sırasına ve zorunlu alanlarına uyar (alım ve satım)", () => {
  for (const b of [alimBaslik(), satimBaslik({ FIS_BANKA_HESABI_ID: 7 })]) {
    const kok = govde(girdi(b), 2);
    blokDenetle(WSDL_TEST, kok, "eDoviz_Belge");
    blokDenetle(WSDL_TEST, blok(kok, "Baslik_Bilgileri"), "Baslik_Bilgileri");
    blokDenetle(WSDL_TEST, blok(kok, "Yetkili_Muessese"), "Yetkili_Muessese_Bilgileri");
    blokDenetle(WSDL_TEST, blok(kok, "Musteri"), "Musteri_Bilgileri");
    blokDenetle(WSDL_TEST, blok(kok, "Alis_Satis_Bilgileri"), "Alis_Satis_Bilgileri");
    blokDenetle(WSDL_TEST, blok(kok, "Odeme_Bilgileri"), "Odeme_Bilgileri");
    // Gümrük tarihleri kaynakta yoksa bilinçli olarak yazılmaz (1.0'dan beri ICE kabul ediyor)
    blokDenetle(WSDL_TEST, blok(kok, "Ek_Bilgiler"), "Ek_Bilgiler", ["Gumruk_Beyan_Tarihi", "DBT_Tarihi", "GMTY_Tarihi"]);
    blokDenetle(WSDL_TEST, blok(kok, "Komisyon_Bilgileri"), "Komisyon_Bilgileri");
    blokDenetle(WSDL_TEST, blok(kok, "Kiymetli_Maden_Bilgileri"), "Kiymetli_Maden_Bilgileri");
    blokDenetle(WSDL_TEST, blok(kok, "Tutar_Bilgileri"), "Tutar_Bilgileri");
    blokDenetle(WSDL_TEST, blok(kok, "BuyBack"), "BuyBack");
  }
});

test("WSDL denetimi bozuk gövdeyi yakalar (sıra, eksik zorunlu, enum, bilinmeyen alan, sayı)", () => {
  const x = buildEDovizInnerXml(LOGIN, girdi(alimBaslik()), 2);
  const bozuk = (xml: string, tip: string, blokAd: string) =>
    assert.throws(() => blokDenetle(WSDL_TEST, blok(parser.parse(xml)[0], blokAd), tip), undefined, `${tip} bozukluğu yakalanmadı`);
  const kur = x.match(/<Kur_Bilgisi>[^<]*<\/Kur_Bilgisi>/)![0];
  bozuk(x.replace(kur, "").replace("<Vergi_Matrah>", kur + "<Vergi_Matrah>"), "Alis_Satis_Bilgileri", "Alis_Satis_Bilgileri");
  bozuk(x.replace(/<Doviz_Burosu_Odeme_Yontemi>[^<]*<\/Doviz_Burosu_Odeme_Yontemi>/, ""), "Odeme_Bilgileri", "Odeme_Bilgileri");
  bozuk(x.replace("<Musteri_Odeme_Yontemi>NAKIT", "<Musteri_Odeme_Yontemi>DIGER"), "Odeme_Bilgileri", "Odeme_Bilgileri");
  bozuk(x.replace("<Uyruk>", "<Uyrugu>X</Uyrugu><Uyruk>"), "Musteri_Bilgileri", "Musteri");
  bozuk(x.replace(/(<Tutar_Bilgileri>[\s\S]*?)<Kur_Bilgisi>[^<]*</, "$1<Kur_Bilgisi>1e-7<"), "Tutar_Bilgileri", "Tutar_Bilgileri");
});

test("1.0 gövdesi canlı WSDL'e uyar ve 2.0 alanı taşımaz; 2.0 gövdesi 1.0 ödeme alanlarını taşımaz", () => {
  const g = girdi(alimBaslik());
  const x1 = buildEDovizInnerXml(LOGIN, g, 1);
  const x2 = buildEDovizInnerXml(LOGIN, g, 2);
  for (const ad of ["Uyruk", "Kur_Bilgisi", "Musteri_Odeme_Yontemi", "Doviz_Burosu_Odeme_Yontemi"]) {
    assert.ok(!x1.includes(`<${ad}>`), `1.0'da ${ad} olmamalı`);
    assert.ok(x2.includes(`<${ad}>`), `2.0'da ${ad} olmalı`);
  }
  for (const ad of ["Odeme_Yontemi", "Son_Odeme_Tarihi", "Odeme_Yapan_Hesap", "Odeme_Yapilan_Hesap", "Aciklama"]) {
    assert.ok(x1.includes(`<${ad}>`), `1.0'da ${ad} olmalı`);
    assert.ok(!x2.includes(`<${ad}>`), `2.0'da ${ad} olmamalı`);
  }
  const k1 = govde(g, 1);
  blokDenetle(WSDL_CANLI, blok(k1, "Odeme_Bilgileri"), "Odeme_Bilgileri");
  blokDenetle(WSDL_CANLI, blok(k1, "Alis_Satis_Bilgileri"), "Alis_Satis_Bilgileri");
  blokDenetle(WSDL_CANLI, blok(k1, "Musteri"), "Musteri_Bilgileri");
  blokDenetle(WSDL_CANLI, blok(k1, "Yetkili_Muessese"), "Yetkili_Muessese_Bilgileri");
  blokDenetle(WSDL_CANLI, blok(k1, "Tutar_Bilgileri"), "Tutar_Bilgileri");
  assert.equal(deger(k1, "Baslik_Bilgileri", "CreditNoteTypeCode"), "DOVIZALIMBELGESI", "1.0 kodu değişmez");
});

/* ---------- Fişten alanlar ---------- */

test("Alım: yönlü kur TL ÷ döviz, uyruk, ödeme nakit/nakit, dosya no Yetkili_Muessese'de, belge tipi ALIM", () => {
  const kok = govde(girdi(alimBaslik()), 2);
  assert.equal(deger(kok, "Baslik_Bilgileri", "CreditNoteTypeCode"), "ALIM");
  assert.equal(deger(kok, "Alis_Satis_Bilgileri", "Kur_Bilgisi"), "65.5");
  assert.equal(deger(kok, "Tutar_Bilgileri", "Kur_Bilgisi"), "65.5");
  assert.equal(deger(kok, "Musteri", "Uyruk"), "TR");
  assert.equal(deger(kok, "Yetkili_Muessese", "Yetkili_Muessese_Dosya_Numarası"), "B2560");
  assert.equal(deger(kok, "Odeme_Bilgileri", "Musteri_Odeme_Yontemi"), "NAKIT");
  assert.equal(deger(kok, "Odeme_Bilgileri", "Doviz_Burosu_Odeme_Yontemi"), "NAKIT");
  // Bankadan ödenen alım: büro TL'yi havale ile öder
  const banka = govde(girdi(alimBaslik({ FIS_BANKA_HESABI_ID: 12 })), 2);
  assert.equal(deger(banka, "Odeme_Bilgileri", "Musteri_Odeme_Yontemi"), "NAKIT");
  assert.equal(deger(banka, "Odeme_Bilgileri", "Doviz_Burosu_Odeme_Yontemi"), "EFTHAVALE");
});

test("Satım (ICE TEST 23.11 + GİB v1.4): hesap kuru Tutar.TL_Karsilik_Kuru'da (döviz ÷ KMV'siz TL), Kur_Bilgisi görünen TL kuru (56,2), karşılık fişteki döviz", () => {
  const g = girdi(satimBaslik({ FIS_BANKA_HESABI_ID: 7 }));
  // KMV 314 kura dahil: vergi hariç 157.360 − 314 = 157.046; 2.800 ÷ 157.046, 10 ondalık (v1.4 kural 25)
  assert.equal(g.tutar.hesapKuru, 0.0178291711);
  const kok = govde(g, 2);
  assert.equal(deger(kok, "Baslik_Bilgileri", "CreditNoteTypeCode"), "SATIM");
  assert.equal(deger(kok, "Tutar_Bilgileri", "TL_Karsilik_Kuru"), "0.017829");
  assert.equal(deger(kok, "Tutar_Bilgileri", "Kur_Bilgisi"), "56.2");
  assert.equal(deger(kok, "Alis_Satis_Bilgileri", "Kur_Bilgisi"), "56.2");
  assert.equal(deger(kok, "Alis_Satis_Bilgileri", "TL_Karsilik_Kuru"), "56.2");
  // ICE "Hesaplanan: 2800.06384, LineExtensionAmount: 2800" diye reddetmişti: karşılık TL × hesap kuru (kuruş); 10 ondalıkla fişteki döviz
  assert.equal(deger(kok, "Tutar_Bilgileri", "LineExtensionAmount"), "2800");
  assert.equal(deger(kok, "Tutar_Bilgileri", "Miktar"), "2800");
  assert.equal(deger(kok, "Alis_Satis_Bilgileri", "Doviz_Miktar"), "2800");
  // 1.0 gövdesi değişmez: karşılık fişteki gibi, TL_Karsilik_Kuru nominal
  const k1 = govde(g, 1);
  assert.equal(deger(k1, "Tutar_Bilgileri", "LineExtensionAmount"), "2800");
  assert.equal(deger(k1, "Tutar_Bilgileri", "TL_Karsilik_Kuru"), "56.2");
  assert.equal(deger(kok, "Odeme_Bilgileri", "Musteri_Odeme_Yontemi"), "EFTHAVALE");
  assert.equal(deger(kok, "Odeme_Bilgileri", "Doviz_Burosu_Odeme_Yontemi"), "NAKIT");
  // Nakit satım
  const nakit = govde(girdi(satimBaslik()), 2);
  assert.equal(deger(nakit, "Odeme_Bilgileri", "Musteri_Odeme_Yontemi"), "NAKIT");
});

test("TL'si yuvarlanmış alım (5 × 43,5 = 217,5 → 218): hesap kuru 43,6 (ICE TEST N vakası), görünen kur 43,5, karşılık 218", () => {
  const g = girdi(alimBaslik({ MIKTAR: 5, KUR: 43.5, PayableAmount: 5, LineExtensionAmount: 218, TaxExclusiveAmount: 218, TaxInclusiveAmount: 218 }));
  assert.equal(g.tutar.hesapKuru, 43.6);
  const kok = govde(g, 2);
  assert.equal(deger(kok, "Tutar_Bilgileri", "TL_Karsilik_Kuru"), "43.6");
  assert.equal(deger(kok, "Tutar_Bilgileri", "Kur_Bilgisi"), "43.5");
  assert.equal(deger(kok, "Tutar_Bilgileri", "LineExtensionAmount"), "218");
  assert.ok(hesapKuraliTutuyor(5, 43.6, 218));
  assert.ok(!hesapKuraliTutuyor(5, 43.5, 218), "nominal kur kuralı geçemezdi");
  assert.deepEqual(edovizSurum2OnKontrol(g).hatalar, []);
});

test("Uyruk: görünümde yoksa yalnız Türk TCKN'si TR sayılır; yabancı kimlik no (99…) tahmin edilmez", () => {
  assert.equal(girdi(alimBaslik({ Customer_Person_NationalityID: "" })).musteri.uyruk, "TR");
  assert.equal(girdi(alimBaslik({ Customer_Person_NationalityID: "de" })).musteri.uyruk, "DE");
  const yabanci = girdi(alimBaslik({ Customer_Person_NationalityID: "", Customer_PartyIdentification_ID: "99123456789" }));
  assert.equal(yabanci.musteri.uyruk, "");
  assert.ok(edovizSurum2OnKontrol(yabanci).hatalar.some((h) => /uyruğu boş/.test(h)));
});

test("Şahıs müessese (11 haneli TCKN): unvan ad/soyad diye bölünür (ICE TEST 23.11 reddi), tek kelimede ön kontrol durdurur", () => {
  const sahis = dovizGirdisi({ baslik: alimBaslik({ Supplier_PartyName: "ABC KUYUMCULUK AŞ" }) }, { vknTckn: "31534209546", dosyaNo: "B2560" });
  assert.equal(sahis.yetkiliMuessese.ad, "ABC KUYUMCULUK");
  assert.equal(sahis.yetkiliMuessese.soyad, "AŞ");
  const kok = govde(sahis, 2);
  assert.equal(deger(kok, "Yetkili_Muessese", "Adi"), "ABC KUYUMCULUK");
  assert.equal(deger(kok, "Yetkili_Muessese", "Soyadi"), "AŞ");
  assert.deepEqual(edovizSurum2OnKontrol(sahis).hatalar, []);
  assert.deepEqual(edovizSurum2OnKontrol(sahis).uyarilar, [], "Person artık kendi UBL'imizde (send_edoviz), uyarı yok");
  // Tüzel (10 hane): ad/soyad yazılmaz
  const tuzel = girdi(alimBaslik({ Supplier_PartyName: "Test Döviz Ltd" }));
  assert.equal(tuzel.yetkiliMuessese.ad, undefined);
  // Tek kelimelik unvanlı şahıs: ICE'ye gitmeden durur
  const tek = dovizGirdisi({ baslik: alimBaslik({ Supplier_PartyName: "KUYUMCU" }) }, { vknTckn: "31534209546", dosyaNo: "B2560" });
  assert.ok(edovizSurum2OnKontrol(tek).hatalar.some((h) => /şahıs firması/.test(h)));
});

test("e-Belge Not: Notlar'a tek satır gider (1.0 ve 2.0), boşsa Notlar boş etiket", () => {
  const g = girdi(alimBaslik({ FIS_E_BELGE_NOT: "  Müşteri  talebiyle\r\nkesildi " }));
  assert.deepEqual(g.notlar, ["Müşteri talebiyle kesildi"]);
  for (const s of [1, 2] as const) {
    const x = buildEDovizInnerXml(LOGIN, g, s);
    assert.ok(x.includes("<Notlar><string>Müşteri talebiyle kesildi</string></Notlar>"), `sürüm ${s}`);
  }
  assert.ok(buildEDovizInnerXml(LOGIN, girdi(alimBaslik()), 2).includes("<Notlar></Notlar>"));
});

/* ---------- Ön kontrol ---------- */

test("Ön kontrol: geçerli alım ve büyük satım temiz (satımda karşılık kurla üretildiği için kural tutar)", () => {
  assert.deepEqual(edovizSurum2OnKontrol(girdi(alimBaslik())), { hatalar: [], uyarilar: [] });
  assert.deepEqual(edovizSurum2OnKontrol(girdi(satimBaslik())), { hatalar: [], uyarilar: [] });
});

test("Çok büyük alım (gerçek veri DAA2026000004761: 22.250 USD, 1.051.315 TL): fişin TL tutarları aynen (ICE TEST T vakası kabul)", () => {
  const b = alimBaslik({ PARA_KODU: "USD", MIKTAR: 22250, KUR: 47.25, PayableAmount: 22250, LineExtensionAmount: 1051315, TaxExclusiveAmount: 1051315, TaxInclusiveAmount: 1051315 });
  const g = girdi(b);
  assert.equal(g.tutar.hesapKuru, 47.2501123596);
  const kok = govde(g, 2);
  // 5. tur: 22.250 × 47,250112 = 1.051.314,99 iken tam 1.051.315 ile ICE hesap hatası vermedi (alımda çarpım denetlenmiyor);
  // v1.4'ün 10 ondalığıyla 22.250 × 47,2501123596 = 1.051.315,00 (kural 56)
  assert.equal(deger(kok, "Tutar_Bilgileri", "LineExtensionAmount"), "1051315");
  assert.equal(deger(kok, "Tutar_Bilgileri", "TaxExclusiveAmount"), "1051315");
  assert.equal(deger(kok, "Tutar_Bilgileri", "TaxInclusiveAmount"), "1051315");
  assert.equal(deger(kok, "Tutar_Bilgileri", "PayableAmount"), "22250");
  assert.deepEqual(edovizSurum2OnKontrol(g).hatalar, []);
});

test("Ön kontrol: alımda karşılık vergi hariç tutara eşit değilse durdurur (ICE kuralı)", () => {
  const g = girdi(alimBaslik());
  g.tutar.taxExclusiveAmount = 6549;
  assert.ok(edovizSurum2OnKontrol(g).hatalar.some((h) => /vergi hariç tutara/.test(h)));
});

test("Ön kontrol: hesap kuru tutarlardan hesaplanamıyorsa (sıfır tutar) durdurur; girdide kalan bozuk kur gönderimde yeniden hesaplanır", () => {
  const g = girdi(alimBaslik());
  g.tutar.payableAmount = 0;
  assert.ok(edovizSurum2OnKontrol(g).hatalar.some((h) => /hesap kuru hesaplanamadı/.test(h)));
  const s = girdi(satimBaslik());
  s.tutar.taxExclusiveAmount = 0;
  assert.ok(edovizSurum2OnKontrol(s).hatalar.some((h) => /hesap kuru hesaplanamadı/.test(h)));
  // Kuyruktaki girdinin kuru bozulmuş olsa da (NaN) belge tutarlardan hesaplanan kurla gider
  const bozuk = girdi(alimBaslik());
  bozuk.tutar.hesapKuru = Number.NaN;
  assert.deepEqual(edovizSurum2OnKontrol(bozuk).hatalar, []);
  assert.equal(ubl(bozuk).PaymentExchangeRate.CalculationRate, "65.5");
});

test("Ön kontrol durdurur: ISO dışı para (ZZZ), dosya no boş, hatalı kimlik, VKN'de unvan yok, 2 ondalık (ad/soyad boşsa tamamlanır)", () => {
  const h = (g: EDovizGirdi) => edovizSurum2OnKontrol(g).hatalar.join(" | ");
  assert.match(h(girdi(alimBaslik({ PARA_KODU: "ZZZ" }))), /ISO 4217/);
  assert.match(h(dovizGirdisi({ baslik: alimBaslik() }, { vknTckn: "1234567890" })), /Dosya No boş/);
  // Ad/soyad boşsa durdurulmaz, ünvandan tamamlanır: son kelime soyad (yönetici kararı 03.12.2026, belge/edovizMusteri.ts)
  const soyadsiz = girdi(alimBaslik({ Customer_PartyName: "NUREDDIN IRFAN KARACA", Customer_Person_FirstName: "", Customer_Person_FamilyName: "" }));
  assert.equal(soyadsiz.musteri.ad, "NUREDDIN IRFAN");
  assert.equal(soyadsiz.musteri.soyad, "KARACA");
  assert.doesNotMatch(h(soyadsiz), /ad ve soyad/);
  assert.match(h(girdi(alimBaslik({ Customer_PartyIdentification_ID: "123456789" }))), /11 haneli TCKN ya da 10 haneli VKN/);
  // VKN'li müşteride ünvan: yoksa kişinin adı soyadı (şahıs firması); o da yoksa uydurulmaz, durdurulur
  assert.equal(girdi(alimBaslik({ Customer_PartyIdentification_ID: "1234567890", Customer_PartyName: "" })).musteri.unvan, "Ayşe Yılmaz");
  assert.match(h(girdi(alimBaslik({ Customer_PartyIdentification_ID: "1234567890", Customer_PartyName: "",
    Customer_Person_FirstName: "", Customer_Person_FamilyName: "" }))), /unvan zorunlu/);
  const g = girdi(alimBaslik());
  g.tutar.payableAmount = 100.123;
  assert.match(h(g), /en çok 2 ondalık/);
  const k = girdi(alimBaslik());
  k.tutar.lineExtensionAmount = 0;
  assert.match(h(k), /hesap kuru hesaplanamadı/);
});

test("Ön kontrol: yalnız pasaportlu müşteri uyarı (ICE testi bekleniyor), durdurmaz", () => {
  const g = girdi(alimBaslik({ Customer_PartyIdentification_ID: "", Customer_PartyIdentification: "", Customer_PartyIdentification_PassportID: "U1234567", Customer_Person_NationalityID: "US" }));
  const s = edovizSurum2OnKontrol(g);
  assert.deepEqual(s.hatalar, []);
  assert.ok(s.uyarilar.some((u) => /yalnız pasaport/.test(u)));
});

test("ICE hesap kuralı (ICE TEST 23.11 cevaplarıyla): tutar × kur kuruşa yuvarlanır, ters yön denetlenmez", () => {
  assert.ok(hesapKuraliTutuyor(100, 50, 5000), "A/I alım geçti");
  assert.ok(hesapKuraliTutuyor(2500, 0.02, 50), "K satım (hesap hatası yoktu)");
  assert.ok(hesapKuraliTutuyor(2810, 0.017794, 50), "L satım: 50,00114 → 50,00 geçti (ters yön 2809,94 ≠ 2810 denetlenmedi)");
  assert.ok(!hesapKuraliTutuyor(157360, 0.017794, 2800), "M satım: 'Hesaplanan: 2800.06384' reddedildi");
  assert.ok(hesapKuraliTutuyor(157360, 0.017794, 2800.06), "M düzeltmesi: karşılık 2800,06");
  assert.ok(!hesapKuraliTutuyor(2500, 50, 50), "B/B2 satım: 'Hesaplanan: 125000.00' reddedildi");
  assert.ok(!hesapKuraliTutuyor(100, 0, 0));
});

/* ---------- 2.0 UBL (send_edoviz, K11) ---------- */

const ublParser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", removeNSPrefix: true, parseTagValue: false });
const ubl = (g: EDovizGirdi) => ublParser.parse(edovizSurum2Ubl(g)).CreditNote;
const metinOf = (v: any) => (v && typeof v === "object" ? String(v["#text"] ?? "") : String(v ?? ""));

test("UBL isimsiz müşteri (örnek: Sebat SBA2026000122880 / SBT2026000160798): TCKN 11111111111, GERCEKKISI, İSİM BEYAN EDİLMEMİŞTİR, müessese adresi, TR; EUR'da USD karşılığı paritedir", () => {
  // Görünüm kimliksiz müşteride kimlik kolonuna tür etiketi yazar, ünvan "İSİM BEYAN EDİLMEMİŞTİR."; adres ve uyruk boş
  const g = girdi(alimBaslik({
    PARA_KODU: "EUR", MIKTAR: 2000, KUR: 55, PaymentExchangeRate: 55, PayableAmount: 2000, PayableAmountCurrency: "EUR",
    LineExtensionAmount: 109200, TaxExclusiveAmount: 109200, TaxInclusiveAmount: 109200, PricingExchangeRate: 1, FIS_GISE_USD_KURU: 47,
    Customer_PartyIdentification: "GERCEKKISI", Customer_PartyIdentification_ID: "", Customer_PartyName: "İSİM BEYAN EDİLMEMİŞTİR.",
    Customer_Person_FirstName: "", Customer_Person_FamilyName: "", Customer_Person_NationalityID: "", Customer_CountryName: "",
    Supplier_StreetName: "Cumhuriyet Mah. Atatürk Cad. No:5", Supplier_CitySubdivisionName: "Didim", Supplier_CityName: "Aydın",
  }));
  assert.deepEqual(edovizSurum2OnKontrol(g).hatalar, [], "kimliksiz müşteri artık durdurulmaz");
  const cus = ubl(g).AccountingCustomerParty.Party;
  const cusId = ([] as any[]).concat(cus.PartyIdentification).map((p: any) => `${p.ID["@schemeID"]}=${metinOf(p.ID)}`);
  assert.deepEqual(cusId, ["TCKN=11111111111", "MUSTERITURU=GERCEKKISI"]);
  assert.equal(metinOf(cus.PartyName.Name), "İSİM BEYAN EDİLMEMİŞTİR");
  assert.deepEqual([cus.Person.FirstName, cus.Person.FamilyName, cus.Person.NationalityID], ["İSİM BEYAN", "EDİLMEMİŞTİR", "TR"]);
  assert.deepEqual([cus.PostalAddress.StreetName, cus.PostalAddress.CitySubdivisionName, cus.PostalAddress.CityName],
    ["Cumhuriyet Mah. Atatürk Cad. No:5", "Didim", "Aydın"]);
  const c = ubl(g);
  // Kur kuruş sayısı 0 olan firmada kur 55'e yuvarlanmış kaydedilmiş; belgenin kuru tutardan: 109.200 / 2.000 = 54,6
  assert.equal(g.alisSatis.tlKarsilikKuru, 54.6);
  assert.equal(g.tutar.tlKarsilikKuru, 54.6);
  assert.equal(c.PaymentExchangeRate.CalculationRate, "54.6");
  // USD karşılığı görünümün PricingExchangeRate'i (1) değil: 54,6 / 47 = 1,161702 → 2.000 EUR ≈ 2.323,40 USD
  assert.deepEqual([c.PricingExchangeRate.SourceCurrencyCode, c.PricingExchangeRate.TargetCurrencyCode, c.PricingExchangeRate.CalculationRate], ["EUR", "USD", "1.161702"]);
});

test("UBL isimli müşteri, kimlik var ama Person/adres boş (örnek: Sebat SBA2026000122780): ünvandan ad-soyad, il/ilçe müesseseden", () => {
  const g = girdi(alimBaslik({
    Customer_PartyIdentification_ID: "13663990984", Customer_PartyName: "VOLKAN ZERMAN",
    Customer_Person_FirstName: "", Customer_Person_FamilyName: "", Customer_Person_NationalityID: "",
    Customer_StreetName: "TEPEKÖY MAH. NO:6", Customer_CitySubdivisionName: "", Customer_CityName: "",
    Supplier_CitySubdivisionName: "Didim", Supplier_CityName: "Aydın",
  }));
  assert.deepEqual(edovizSurum2OnKontrol(g).hatalar, []);
  const cus = ubl(g).AccountingCustomerParty.Party;
  const cusId = ([] as any[]).concat(cus.PartyIdentification).map((p: any) => `${p.ID["@schemeID"]}=${metinOf(p.ID)}`);
  assert.deepEqual(cusId, ["TCKN=13663990984", "MUSTERITURU=GERCEKKISI"]);
  assert.deepEqual([cus.Person.FirstName, cus.Person.FamilyName, cus.Person.NationalityID], ["VOLKAN", "ZERMAN", "TR"]);
  assert.deepEqual([cus.PostalAddress.StreetName, cus.PostalAddress.CitySubdivisionName, cus.PostalAddress.CityName],
    ["TEPEKÖY MAH. NO:6", "Didim", "Aydın"]);
});

test("UBL örnek belgelerdeki gibi (Sebat 4 belge, 03.12.2026 karşılaştırması): ülke kodu TR, TCKN'li müşteride vergi dairesi, Dosya No-Şube, alt kutu notları", () => {
  const s = ubl(girdi(satimBaslik({ Customer_TaxSchemeName: "SARAYLAR VD", VEZNE_KODU: "04", PARA_ADI: "AVRUPA PARA BİRİMİ", FIS_E_BELGE_NOT: "Fiş notu" })));
  const cus = s.AccountingCustomerParty.Party;
  assert.equal(cus.PostalAddress.Country.IdentificationCode, "TR");
  assert.equal(cus.PostalAddress.Country.Name, "Türkiye");
  assert.equal(cus.PartyTaxScheme.TaxScheme.Name, "SARAYLAR VD", "TCKN'li müşteride de vergi dairesi (SBT2026000161696)");
  // GİB XSLT'si "Dosya No-Şube Kodu"nu buradan basıyor; yazılmazsa satır boş kalıyordu
  const pm = ([] as any[]).concat(s.PaymentMeans);
  assert.equal(metinOf(pm[1].PayeeFinancialAccount.FinancialInstitutionBranch.FinancialInstitution.Name), "B2560");
  assert.equal(pm[0].PayerFinancialAccount.FinancialInstitutionBranch, undefined, "müşterinin hesabına yazılmaz");
  assert.deepEqual(([] as any[]).concat(s.Note).map(metinOf), [
    "Yazıyla: #YÜZELLİYEDİBİNÜÇYÜZALTMIŞ TL#", "K.M.V. kura dahildir.", "Ülke kodu: TR", "Uyruk: TR",
    "Satışın dayanağı: 32 Sayılı Karar", "Vezne: 04", "Açıklama: AVRUPA PARA BİRİMİ", "Fiş notu",
  ]);
  // Alım: yazıyla vergi dahil TL, satışın dayanağı yok
  const a = ubl(girdi(alimBaslik({ VEZNE_KODU: "", PARA_ADI: "" })));
  assert.deepEqual(([] as any[]).concat(a.Note).map(metinOf), ["Yazıyla: #ALTIBİNBEŞYÜZELLİ TL#", "K.M.V. kura dahildir.", "Ülke kodu: TR", "Uyruk: TR"]);
  // Yabancı ülkede ülke kodu uydurulmaz (alan seçimli), vergi dairesi yoksa PartyTaxScheme yazılmaz
  const y = ubl(girdi(alimBaslik({ Customer_CountryName: "Almanya", Customer_Person_NationalityID: "DE" }))).AccountingCustomerParty.Party;
  assert.equal(y.PostalAddress.Country.IdentificationCode, undefined);
  assert.equal(y.PostalAddress.Country.Name, "Almanya");
  assert.equal(y.PartyTaxScheme, undefined);
  // Dosya no boşsa şube bloğu yazılmaz (ön kontrol zaten durdurur)
  const bos = ubl(dovizGirdisi({ baslik: alimBaslik() }, { vknTckn: "1234567890" }));
  assert.equal(([] as any[]).concat(bos.PaymentMeans)[1].PayeeFinancialAccount.FinancialInstitutionBranch, undefined);
});

test("UBL alım (tüzel): GİB v1.3 alanları — SUBENO, MUSTERITURU, Person+uyruk, 2 PaymentMeans, USD karşılığı, yönlü kur, para birimleri, XSLT", () => {
  const c = ubl(girdi(alimBaslik()));
  assert.equal(c.ProfileID, "EDOVIZBELGE");
  assert.equal(c.CreditNoteTypeCode, "ALIM");
  assert.equal(c.ID, "DAA2026000019678");
  assert.equal(c.IssueDate, "2026-11-30");
  assert.equal(c.IssueTime, "13:15:00", "TR saati");
  const sup = c.AccountingSupplierParty.Party;
  const supId = ([] as any[]).concat(sup.PartyIdentification).map((p: any) => `${p.ID["@schemeID"]}=${metinOf(p.ID)}`);
  assert.deepEqual(supId, ["VKN=1234567890", "SUBENO=B2560"]);
  assert.equal(sup.Person, undefined, "tüzel müessesede Person yok");
  const cus = c.AccountingCustomerParty.Party;
  const cusId = ([] as any[]).concat(cus.PartyIdentification).map((p: any) => `${p.ID["@schemeID"]}=${metinOf(p.ID)}`);
  assert.deepEqual(cusId, ["TCKN=12345678901", "MUSTERITURU=GERCEKKISI"]);
  assert.deepEqual([cus.Person.FirstName, cus.Person.FamilyName, cus.Person.NationalityID], ["Ayşe", "Yılmaz", "TR"]);
  const pm = ([] as any[]).concat(c.PaymentMeans);
  assert.equal(pm.length, 2);
  assert.equal(metinOf(pm[0].PaymentMeansCode), "10");
  assert.equal(metinOf(pm[0].PayerFinancialAccount.ID), "0");
  assert.equal(metinOf(pm[1].PaymentMeansCode), "10");
  assert.equal(metinOf(pm[1].PayeeFinancialAccount.ID), "0");
  // USD karşılığı: GBP 65,5 / USD gişe 51,2 = 1,279297 (ICE bu alan yokken belgeyi kaydedemedi)
  const fk = c.PricingExchangeRate;
  assert.deepEqual([fk.SourceCurrencyCode, fk.TargetCurrencyCode, fk.CalculationRate], ["GBP", "USD", "1.279297"]);
  const ok = c.PaymentExchangeRate;
  assert.deepEqual([ok.SourceCurrencyCode, ok.TargetCurrencyCode, ok.CalculationRate], ["GBP", "TRY", "65.5"]);
  const t = c.LegalMonetaryTotal;
  assert.deepEqual([metinOf(t.LineExtensionAmount), t.LineExtensionAmount["@currencyID"]], ["6550.00", "TRY"]);
  assert.deepEqual([metinOf(t.PayableAmount), t.PayableAmount["@currencyID"]], ["100.00", "GBP"]);
  const refler = ([] as any[]).concat(c.AdditionalDocumentReference);
  const xslt = refler.find((r: any) => r.DocumentType === "XSLT");
  assert.ok(xslt, "XSLT eki var");
  const sablon = Buffer.from(metinOf(xslt.Attachment.EmbeddedDocumentBinaryObject), "base64").toString("utf8");
  assert.equal(sablon, fs.readFileSync(path.join(KOK, "Backend/belge/xslt/edovizAlim.xslt"), "utf8"), "GİB alım şablonu değişmeden");
  assert.ok(refler.some((r: any) => r.DocumentTypeCode === "ISTATISTIKNO" && metinOf(r.ID) === "9249"));
  assert.equal(metinOf(c.TaxTotal.TaxSubtotal.TaxCategory.TaxScheme.TaxTypeCode), "0021");
});

test("UBL satım (şahıs müessese, banka): Person (unvandan ad/soyad, uyruk TR), müşteri EFT 46/IBAN, TRY→döviz kur, karşılık 2.800 (KMV kura dahil: vergi hariç 157.046)", () => {
  const g = dovizGirdisi(
    { baslik: satimBaslik({ FIS_BANKA_HESABI_ID: 7, Supplier_PartyName: "AHMET YILMAZ KUYUMCULUK" }) },
    { vknTckn: "31534209546", dosyaNo: "B2560" }
  );
  const c = ubl(g);
  assert.equal(c.CreditNoteTypeCode, "SATIM");
  const sup = c.AccountingSupplierParty.Party;
  assert.equal(([] as any[]).concat(sup.PartyIdentification)[0].ID["@schemeID"], "TCKN");
  assert.deepEqual([sup.Person.FirstName, sup.Person.FamilyName, sup.Person.NationalityID], ["AHMET YILMAZ", "KUYUMCULUK", "TR"]);
  assert.equal(c.Signature.ID["@schemeID"], "VKN_TCKN");
  const pm = ([] as any[]).concat(c.PaymentMeans);
  assert.deepEqual([metinOf(pm[0].PaymentMeansCode), metinOf(pm[0].PayerFinancialAccount.ID)], ["46", "TR000000000000000000000000"]);
  assert.deepEqual([metinOf(pm[1].PaymentMeansCode), metinOf(pm[1].PayeeFinancialAccount.ID)], ["10", "0"]);
  const ok = c.PaymentExchangeRate;
  assert.deepEqual([ok.SourceCurrencyCode, ok.TargetCurrencyCode, ok.CalculationRate], ["TRY", "EUR", "0.0178291711"]);
  assert.equal(c.PricingExchangeRate.CalculationRate, "1.097656", "EUR 56,2 / USD 51,2");
  const t = c.LegalMonetaryTotal;
  assert.deepEqual([metinOf(t.LineExtensionAmount), t.LineExtensionAmount["@currencyID"]], ["2800.00", "EUR"]);
  assert.deepEqual([metinOf(t.PayableAmount), t.PayableAmount["@currencyID"]], ["157360.00", "TRY"]);
  assert.deepEqual([metinOf(t.TaxExclusiveAmount), t.TaxExclusiveAmount["@currencyID"]], ["157046.00", "TRY"]);
  assert.deepEqual([metinOf(t.TaxInclusiveAmount), t.TaxInclusiveAmount["@currencyID"]], ["157360.00", "TRY"]);
  const xslt = ([] as any[]).concat(c.AdditionalDocumentReference).find((r: any) => r.DocumentType === "XSLT");
  const sablon = Buffer.from(metinOf(xslt.Attachment.EmbeddedDocumentBinaryObject), "base64").toString("utf8");
  assert.equal(sablon, fs.readFileSync(path.join(KOK, "Backend/belge/xslt/edovizSatim.xslt"), "utf8"), "GİB satım şablonu değişmeden");
});

test("UBL: USD belgede USD karşılığı USD→USD 1; USD gişe kuru yoksa ön kontrol durdurur; e-Belge Not ve kaçış", () => {
  const usd = ubl(girdi(alimBaslik({ PARA_KODU: "USD", KUR: 51.2, PayableAmount: 100, LineExtensionAmount: 5120, TaxExclusiveAmount: 5120, TaxInclusiveAmount: 5120 })));
  const fk = usd.PricingExchangeRate;
  assert.deepEqual([fk.SourceCurrencyCode, fk.TargetCurrencyCode, fk.CalculationRate], ["USD", "USD", "1"]);
  const kursuz = girdi(alimBaslik({ FIS_GISE_USD_KURU: null }));
  assert.ok(edovizSurum2OnKontrol(kursuz).hatalar.some((h) => /USD karşılık kuru/.test(h)));
  const xml = edovizSurum2Ubl(girdi(alimBaslik({ FIS_E_BELGE_NOT: "A&B <not>", Supplier_PartyName: "X & Y Döviz" })));
  assert.ok(xml.includes("<cbc:Note>A&amp;B &lt;not&gt;</cbc:Note>"));
  assert.ok(xml.includes("<cbc:Name>X &amp; Y Döviz</cbc:Name>"));
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?><CreditNote '));
});

test("Gönderim yolu: 2.0'da send_edoviz (tek kat Base64 UBL), 1.0'da send_edoviz_basic", async () => {
  const cagrilar: { method: string; govde: string }[] = [];
  const eskiFetch = globalThis.fetch;
  const eskiOrtam = process.env.EDOVIZ_SURUM;
  globalThis.fetch = (async (_url: any, init: any) => {
    const method = String(init?.headers?.SOAPAction || "").split("/").pop()!.replaceAll('"', "");
    cagrilar.push({ method, govde: String(init?.body || "") });
    const deger: Record<string, string> = {
      Login:
        "<isSuccecss>true</isSuccecss><Login_Request_Header><Session_ID>s</Session_ID><IP_Number>1</IP_Number><Security_Key>k</Security_Key></Login_Request_Header>",
      send_edoviz: "<success>true</success><response_code>0</response_code><response_message>Başarı ile tamamlandı</response_message>",
      send_edoviz_basic: "<success>true</success><response_code>0</response_code>",
    };
    return new Response(
      `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${method}Response><${method}Result>${deger[method]}</${method}Result></${method}Response></soap:Body></soap:Envelope>`
    );
  }) as any;
  try {
    const config = { servisUrl: ICE_TEST, kullaniciAdi: "t", sifre: "t", uygulamaAdi: "t", uygulamaSurum: "1" } as any;
    const g = girdi(alimBaslik());
    process.env.EDOVIZ_SURUM = "2";
    const s2 = await sendEDoviz(config, g);
    assert.equal(String(s2.success), "true");
    const gonderim = cagrilar.find((c) => c.method === "send_edoviz");
    assert.ok(gonderim, "2.0 send_edoviz çağırmalı");
    const b64 = gonderim!.govde.match(/<edoviz_creditnote>([^<]*)</)![1];
    const icerik = Buffer.from(b64, "base64").toString("utf8");
    assert.ok(icerik.startsWith("<?xml") && icerik.includes("<cbc:ID>DAA2026000019678</cbc:ID>"), "tek kat Base64 UBL");
    assert.equal(icerik, edovizSurum2Ubl(g));
    cagrilar.length = 0;
    process.env.EDOVIZ_SURUM = "1";
    await sendEDoviz(config, g);
    assert.deepEqual(cagrilar.filter((c) => c.method !== "Login").map((c) => c.method), ["send_edoviz_basic"]);
  } finally {
    globalThis.fetch = eskiFetch;
    if (eskiOrtam === undefined) delete process.env.EDOVIZ_SURUM;
    else process.env.EDOVIZ_SURUM = eskiOrtam;
  }
});

test("surum2Tutarlari: alım fişteki gibi; satım karşılığı TL × kur", () => {
  assert.deepEqual(surum2Tutarlari(girdi(alimBaslik())), { karsilik: 6550, vergiHaric: 6550, vergiDahil: 6550 });
  // Satım KMV 314 kura dahil (GİB v1.4): vergi hariç 157.046 + 314 = vergi dahil 157.360; karşılık fişteki 2.800 EUR
  assert.deepEqual(surum2Tutarlari(girdi(satimBaslik())), { karsilik: 2800, vergiHaric: 157046, vergiDahil: 157360 });
});

/* ---------- Kıymetli maden (altın) belgesi: EKIYMETLIMADENBELGE (GİB v1.3, yerel veri LKY_TEST_F9_R AUX fişleri) ---------- */

/** Gram altın alımı: DAA2026000019437, 2 gr × 6.230 = 12.460 TL (görünüm: PARA_KODU AUX, CurrencyCode GLD, Payable maden) */
const altinAlim = (ek: Record<string, any> = {}) =>
  alimBaslik({
    BELGE_NO: "DAA2026000019437", ID: "DAA2026000019437", PARA_KODU: "AUX", CurrencyCode: "GLD", PARA_ADI: "ALTIN GR",
    MIKTAR: 2, KUR: 6230, PaymentExchangeRate: 6230, PayableAmount: 2, PayableAmountCurrency: "GLD",
    LineExtensionAmount: 12460, TaxExclusiveAmount: 12460, TaxInclusiveAmount: 12460, FIS_GISE_USD_KURU: null, ...ek,
  });
/** Gram altın satışı: DSS2026000006924, 71 gr, 450.500 TL (görünüm: Payable TL, LineExtension maden) */
const altinSatim = (ek: Record<string, any> = {}) =>
  satimBaslik({
    BELGE_NO: "DSS2026000006924", ID: "DSS2026000006924", PARA_KODU: "AUX", CurrencyCode: "GLD", PARA_ADI: "ALTIN GR",
    MIKTAR: 71, KUR: 6345.0704, PaymentExchangeRate: 0.000157602664266735, PayableAmount: 450500, LineExtensionAmount: 71,
    LineExtensionAmountCurrency: "GLD", TaxExclusiveAmount: 450500, TaxInclusiveAmount: 450500, TaxAmount: 0, TaxPercent: 0,
    TaxableAmount: 450500, ...ek,
  });
const notlarOf = (c: any): string[] => ([] as any[]).concat(c.Note ?? []).map(metinOf);

test("Altın alımı (AUX / GLD → XAU_24G): EKIYMETLIMADENBELGE, maden → TRY birim fiyat 6.230, USD kuru gerekmez, ön kontrol temiz", () => {
  const g = girdi(altinAlim());
  assert.equal(g.profileId, "EKIYMETLIMADENBELGE");
  assert.equal(g.tutar.kod, "XAU_24G");
  assert.equal(g.tutar.hesapKuru, 6230);
  assert.deepEqual(edovizSurum2OnKontrol(g), { hatalar: [], uyarilar: [] });
  const c = ubl(g);
  assert.equal(c.ProfileID, "EKIYMETLIMADENBELGE");
  assert.equal(c.CreditNoteTypeCode, "ALIM");
  const ok = c.PaymentExchangeRate;
  assert.deepEqual([ok.SourceCurrencyCode, ok.TargetCurrencyCode, ok.CalculationRate], ["XAU_24G", "TRY", "6230"]);
  const fk = c.PricingExchangeRate;
  assert.deepEqual([fk.SourceCurrencyCode, fk.TargetCurrencyCode, fk.CalculationRate], ["XAU_24G", "TRY", "6230"], "birim fiyat, USD değil");
  const t = c.LegalMonetaryTotal;
  assert.deepEqual([metinOf(t.LineExtensionAmount), t.LineExtensionAmount["@currencyID"]], ["12460.00", "TRY"]);
  assert.deepEqual([metinOf(t.PayableAmount), t.PayableAmount["@currencyID"]], ["2.00", "XAU_24G"]);
  const n = notlarOf(c);
  assert.ok(n.includes("Açıklama: ALTIN GR"));
  assert.ok(n.includes("Kıymetli maden miktarı: 2 ALTIN GR"));
  assert.ok(!n.includes("ALTIN GR"), "döviz adı çıplak not olarak tekrar yazılmaz");
  const sablon = Buffer.from(metinOf(([] as any[]).concat(c.AdditionalDocumentReference).find((r: any) => r.DocumentType === "XSLT")
    .Attachment.EmbeddedDocumentBinaryObject), "base64").toString("utf8");
  assert.equal(sablon, fs.readFileSync(path.join(KOK, "Backend/belge/xslt/edovizAlim.xslt"), "utf8"), "GİB alım şablonu (kıymetli maden bölümü içinde)");
});

test("Altın satışı: TRY → XAU_24G, kur 10 ondalık (0,0001576027; v1.3'te 0,000158 → 71,18 gr), belgedeki miktar fişteki 71 gr, birim fiyat notta", () => {
  const g = girdi(altinSatim());
  assert.equal(g.profileId, "EKIYMETLIMADENBELGE");
  assert.equal(g.tutar.hesapKuru, 0.0001576027);
  assert.deepEqual(surum2Tutarlari(g), { karsilik: 71, vergiHaric: 450500, vergiDahil: 450500 });
  const ok = edovizSurum2OnKontrol(g);
  assert.deepEqual(ok, { hatalar: [], uyarilar: [] }, "10 ondalıkla maden miktarı sapmıyor, uyarı yok");
  const c = ubl(g);
  assert.deepEqual([c.PaymentExchangeRate.SourceCurrencyCode, c.PaymentExchangeRate.TargetCurrencyCode, c.PaymentExchangeRate.CalculationRate],
    ["TRY", "XAU_24G", "0.0001576027"]);
  assert.deepEqual([c.PricingExchangeRate.SourceCurrencyCode, c.PricingExchangeRate.TargetCurrencyCode, c.PricingExchangeRate.CalculationRate],
    ["TRY", "XAU_24G", "0.0001576027"]);
  const t = c.LegalMonetaryTotal;
  assert.deepEqual([metinOf(t.LineExtensionAmount), t.LineExtensionAmount["@currencyID"]], ["71.00", "XAU_24G"]);
  assert.deepEqual([metinOf(t.PayableAmount), t.PayableAmount["@currencyID"]], ["450500.00", "TRY"]);
  assert.ok(notlarOf(c).includes("Kıymetli maden miktarı: 71 ALTIN GR, birim fiyatı: 6.345,07 TL"), notlarOf(c).join(" / "));
  // ICE'nin satım denetimi (TaxExclusive × kur = karşılık) tutar
  assert.ok(hesapKuraliTutuyor(450500, 0.0001576027, 71));
  // 1 gr × 6.400 (DSS2026000006953, BSMV 13 kura dahil): vergi hariç 6.387 × 0,000156568 = 1,00 gr, sapma yok, uyarı yok
  const kucuk = girdi(altinSatim({ MIKTAR: 1, KUR: 6400, PayableAmount: 6400, LineExtensionAmount: 1, TaxExclusiveAmount: 6400,
    TaxInclusiveAmount: 6400, TaxAmount: 13, TaxPercent: 0.2, TaxableAmount: 6400 }));
  assert.equal(surum2Tutarlari(kucuk).karsilik, 1);
  assert.deepEqual(edovizSurum2OnKontrol(kucuk), { hatalar: [], uyarilar: [] });
});

test("Altın kodu: Para Tanımları XML kodu GİB kodu ise o (XAU_22C); GİB'in tanımadığı maden kodu (XAU ons) ön kontrolde durur", () => {
  const ceyrek = girdi(altinAlim({ PARA_KODU: "CEY", CurrencyCode: "XAU_22C", PARA_ADI: "ÇEYREK ALTIN", MIKTAR: 3, KUR: 10500,
    PayableAmount: 3, LineExtensionAmount: 31500, TaxExclusiveAmount: 31500, TaxInclusiveAmount: 31500 }));
  assert.equal(ceyrek.tutar.kod, "XAU_22C");
  assert.equal(ceyrek.profileId, "EKIYMETLIMADENBELGE");
  assert.deepEqual(edovizSurum2OnKontrol(ceyrek).hatalar, []);
  const ons = girdi(altinAlim({ PARA_KODU: "ONS", CurrencyCode: "XAU", PARA_ADI: "ONS ALTIN" }));
  assert.equal(ons.profileId, "EKIYMETLIMADENBELGE");
  assert.match(edovizSurum2OnKontrol(ons).hatalar.join(" "), /GİB'in kodlarından değil .*XAU_24G/);
  // Döviz belgesi etkilenmez: EUR'da senaryo EDOVIZBELGE, kod EUR
  const eur = girdi(satimBaslik({ CurrencyCode: "EUR" }));
  assert.deepEqual([eur.profileId, eur.tutar.kod], ["EDOVIZBELGE", "EUR"]);
});

/** Kimliksiz müşteri: görünüm kimlik kolonuna tür etiketi, ünvana "İSİM BEYAN EDİLMEMİŞTİR." yazar; adres ve uyruk boş */
const KIMLIKSIZ = {
  Customer_PartyIdentification: "GERCEKKISI", Customer_PartyIdentification_ID: "", Customer_PartyName: "İSİM BEYAN EDİLMEMİŞTİR.",
  Customer_Person_FirstName: "", Customer_Person_FamilyName: "", Customer_Person_NationalityID: "", Customer_CountryName: "",
  Customer_StreetName: "", Customer_CityName: "", Customer_CitySubdivisionName: "",
  Supplier_StreetName: "Cumhuriyet Mah. Atatürk Cad. No:5", Supplier_CitySubdivisionName: "Didim", Supplier_CityName: "Aydın",
};

test("Altın + boş bilgiler (07.12.2026, dövizdeki XML mantığı): kimliksiz müşteri ve boş XML kodu döviz belgesindeki kuralla dolar", () => {
  for (const [ad, baslik] of [
    ["alım, XML kodu GLD", altinAlim(KIMLIKSIZ)],
    ["satım, XML kodu GLD", altinSatim(KIMLIKSIZ)],
    // Para Tanımları › XML kodu boş: görünümün CurrencyCode'u boş gelir, para kodu AUX'tan XAU_24G
    ["alım, XML kodu boş", altinAlim({ ...KIMLIKSIZ, CurrencyCode: "", PayableAmountCurrency: "" })],
    ["satım, XML kodu boş", altinSatim({ ...KIMLIKSIZ, CurrencyCode: "", LineExtensionAmountCurrency: "" })],
  ] as const) {
    const g = girdi(baslik);
    assert.deepEqual([g.profileId, g.tutar.kod], ["EKIYMETLIMADENBELGE", "XAU_24G"], ad);
    assert.deepEqual(edovizSurum2OnKontrol(g).hatalar, [], `${ad}: kimliksiz altın durdurulmaz`);
    const c = ubl(g);
    const cus = c.AccountingCustomerParty.Party;
    const cusId = ([] as any[]).concat(cus.PartyIdentification).map((p: any) => `${p.ID["@schemeID"]}=${metinOf(p.ID)}`);
    assert.deepEqual(cusId, ["TCKN=11111111111", "MUSTERITURU=GERCEKKISI"], ad);
    assert.equal(metinOf(cus.PartyName.Name), "İSİM BEYAN EDİLMEMİŞTİR", ad);
    assert.deepEqual([cus.Person.FirstName, cus.Person.FamilyName, cus.Person.NationalityID], ["İSİM BEYAN", "EDİLMEMİŞTİR", "TR"], ad);
    assert.deepEqual([cus.PostalAddress.StreetName, cus.PostalAddress.CitySubdivisionName, cus.PostalAddress.CityName],
      ["Cumhuriyet Mah. Atatürk Cad. No:5", "Didim", "Aydın"], `${ad}: adres müesseseden`);
    // Belgedeki bütün para birimleri GİB kodu (XAU_24G / TRY); AUX, GLD ya da boş kalmaz
    const birimler = [...edovizSurum2Ubl(g).matchAll(/currencyID="([^"]*)"|<cbc:(?:Source|Target)CurrencyCode>([^<]*)</g)].map((m) => m[1] ?? m[2]);
    assert.ok(birimler.length > 0 && birimler.every((b) => b === "XAU_24G" || b === "TRY"), `${ad}: ${[...new Set(birimler)].join(",")}`);
  }
});

/* ---------- Canlı DSS2026000007641 (07.12.2026): "224 Ayar Gram Altın", birim fiyat 6.289,31, müşteri adresi "09270/ DİDİM" ---------- */

const satirOf = (c: any) => c.CreditNoteLine;

test("Altın belge satırı: fişteki gerçek miktar birimiyle (CreditedQuantity GRM / C62) ve TL birim fiyat (Price); toplamlar aynı, dövizde satır yalnız ID", () => {
  const vakalar: [string, Record<string, any>, string, string, string][] = [
    // [ad, başlık, miktar, birim, birim fiyat]
    ["satım 71 gr / 450.500 TL", altinSatim(), "71", "GRM", "6345.07"],
    ["satım 2 gr / 12.550 TL (canlı DSS2026000007641)", altinSatim({ MIKTAR: 2, KUR: 6275, PaymentExchangeRate: 2 / 12550, PayableAmount: 12550,
      LineExtensionAmount: 2, TaxExclusiveAmount: 12550, TaxInclusiveAmount: 12550, TaxableAmount: 12550 }), "2", "GRM", "6275.00"],
    ["alım 2,5 gr × 6.230", altinAlim({ MIKTAR: 2.5, PayableAmount: 2.5, LineExtensionAmount: 15575, TaxExclusiveAmount: 15575,
      TaxInclusiveAmount: 15575 }), "2.5", "GRM", "6230.00"],
    ["alım 3 çeyrek × 10.500", altinAlim({ PARA_KODU: "CEY", CurrencyCode: "XAU_22C", PARA_ADI: "ÇEYREK ALTIN", MIKTAR: 3, KUR: 10500,
      PaymentExchangeRate: 10500, PayableAmount: 3, LineExtensionAmount: 31500, TaxExclusiveAmount: 31500, TaxInclusiveAmount: 31500 }), "3", "C62", "10500.00"],
  ];
  for (const [ad, baslik, miktar, birim, fiyat] of vakalar) {
    const g = girdi(baslik);
    assert.deepEqual(edovizSurum2OnKontrol(g).hatalar, [], ad);
    const s = satirOf(ubl(g));
    assert.equal(metinOf(s.ID), "1", ad);
    assert.deepEqual([metinOf(s.CreditedQuantity), s.CreditedQuantity["@unitCode"]], [miktar, birim], ad);
    assert.deepEqual([metinOf(s.Price.PriceAmount), s.Price.PriceAmount["@currencyID"]], [fiyat, "TRY"], ad);
  }
  // Satır yalnız görünüm içindir; toplamlar GİB kuralından (71 gr satımda 10 ondalık kurla belgedeki maden tutarı 71,00)
  const t = ubl(girdi(altinSatim())).LegalMonetaryTotal;
  assert.deepEqual([metinOf(t.LineExtensionAmount), metinOf(t.PayableAmount)], ["71.00", "450500.00"]);
  // Satır şema sırasında: ID, CreditedQuantity, Price (UBL 2.1 CreditNoteLine)
  assert.match(edovizSurum2Ubl(girdi(altinSatim())), /<cac:CreditNoteLine><cbc:ID>1<\/cbc:ID><cbc:CreditedQuantity unitCode="GRM">71<\/cbc:CreditedQuantity><cac:Price><cbc:PriceAmount currencyID="TRY">6345\.07<\/cbc:PriceAmount><\/cac:Price><\/cac:CreditNoteLine><\/CreditNote>$/);
  // Döviz belgesi GİB örneğindeki gibi: tek boş satır
  assert.match(edovizSurum2Ubl(girdi(satimBaslik())), /<cac:CreditNoteLine><cbc:ID>1<\/cbc:ID><\/cac:CreditNoteLine><\/CreditNote>$/);
});

test("Altın görünüm şablonu (belgeye gömülen XSLT): miktar ve birim fiyat belge satırından; küsuratsız '###.##0' ve '(ADET)' kalmadı; döviz kısmı GİB'in", () => {
  const kok = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../belge/xslt");
  for (const ad of ["edovizAlim.xslt", "edovizSatim.xslt"]) {
    const x = fs.readFileSync(path.join(kok, ad), "utf8");
    assert.equal(XMLValidator.validate(x), true, `${ad} bozuk XML`);
    assert.ok(x.includes("/n1:CreditNote/cac:CreditNoteLine/cbc:CreditedQuantity"), `${ad}: miktar satırdan okunmuyor`);
    assert.ok(x.includes("format-number($satirMiktar, '###.##0,###', 'european')"), `${ad}: miktar küsuratlı değil`);
    assert.equal((x.match(/string\(\/n1:CreditNote\/cac:CreditNoteLine\/cac:Price\/cbc:PriceAmount\) != ''/g) || []).length, 2, `${ad}: iki Birim Fiyatı hücresi`);
    assert.ok(!/format-number\(\., '###\.##0', 'european'\)/.test(x), `${ad}: GİB'in küsuratsız miktar biçimi kalmış`);
    assert.ok(!x.includes("(ADET)"), `${ad}: "(ADET)" etiketi kalmış`);
    // Döviz tutarlarını basan GİB şablonu (Curr_Type) aynen duruyor
    assert.ok(/<xsl:template name="Curr_Type">\s*<xsl:value-of select="format-number\(\., '###\.##0,00', 'european'\)"\/>/.test(x), `${ad}: Curr_Type değişmiş`);
  }
});

test("Kimliksiz müşterinin kartındaki yarım adres (ilçe '09270', il 'DİDİM') belgeye gitmez: müessese adresi; isimli müşteride rakam il/ilçe sayılmaz", () => {
  const muessese = { Supplier_StreetName: "YENI MAH KAHRAMANLAR APT NO 80", Supplier_CitySubdivisionName: "DİDİM", Supplier_CityName: "AYDIN" };
  // Canlı DSS2026000007641: kimliksiz, isimsiz; ilçe kutusunda posta kodu, il kutusunda ilçe
  for (const [ad, ek] of [
    ["ilçe 09270, il DİDİM", { Customer_CitySubdivisionName: "09270", Customer_CityName: "DİDİM" }],
    ["yalnız sokak", { Customer_StreetName: "Atatürk Cad." }],
    ["başka il", { Customer_StreetName: "Kordon", Customer_CitySubdivisionName: "Konak", Customer_CityName: "İzmir" }],
  ] as const) {
    const m = edovizMusteriKimligi({ ...KIMLIKSIZ, ...muessese, ...ek });
    assert.deepEqual([m.vknTckn, m.unvan, m.adres, m.ilce, m.sehir, m.ulke],
      ["11111111111", "İSİM BEYAN EDİLMEMİŞTİR", "YENI MAH KAHRAMANLAR APT NO 80", "DİDİM", "AYDIN", "Türkiye"], ad);
    assert.ok(m.tamamlanan.includes("Adres"), ad);
  }
  // UBL'de de: müşteri adresi müessesenin
  const c = ubl(girdi(altinSatim({ ...KIMLIKSIZ, ...muessese, Customer_CitySubdivisionName: "09270", Customer_CityName: "DİDİM" })));
  const a = c.AccountingCustomerParty.Party.PostalAddress;
  assert.deepEqual([a.StreetName, a.CitySubdivisionName, a.CityName], ["YENI MAH KAHRAMANLAR APT NO 80", "DİDİM", "AYDIN"]);
  // İsimli müşteri: sokak korunur; il kutusundaki müessese ilçesi ilçeye, il müesseseden; rakam ilçe boş sayılır
  const isimli = { Customer_PartyIdentification_ID: "10000000146", Customer_PartyName: "AHMET YILMAZ", Customer_Person_FirstName: "AHMET",
    Customer_Person_FamilyName: "YILMAZ", Customer_StreetName: "Çamlık Mah. 5. Sok. No:3" };
  const m1 = edovizMusteriKimligi({ ...isimli, ...muessese, Customer_CitySubdivisionName: "09270", Customer_CityName: "DİDİM" });
  assert.deepEqual([m1.adres, m1.ilce, m1.sehir], ["Çamlık Mah. 5. Sok. No:3", "DİDİM", "AYDIN"]);
  const m2 = edovizMusteriKimligi({ ...isimli, ...muessese, Customer_CitySubdivisionName: "35000", Customer_CityName: "İZMİR" });
  assert.deepEqual([m2.adres, m2.ilce, m2.sehir], ["Çamlık Mah. 5. Sok. No:3", "MERKEZ", "İZMİR"]);
  const m3 = edovizMusteriKimligi({ ...isimli, ...muessese, Customer_CitySubdivisionName: "Bornova", Customer_CityName: "İzmir" });
  assert.deepEqual([m3.adres, m3.ilce, m3.sehir, m3.tamamlanan.includes("İl/ilçe")], ["Çamlık Mah. 5. Sok. No:3", "Bornova", "İzmir", false]);
});

/* ---------- KMV ayrı yazımı: GİB paket v1.4 (14.12.2026), ICE TEST 18.12.2026 — docs/EDOVIZ_KMV_V14_YOL_HARITASI.md ---------- */

/** DSS2026000000827 gibi: 1.280 USD satış, 60.032 TL, KMV 120 kura dahil (görünüm vergi hariç = vergi dahil = ödenecek brüt yazar) */
const kmvSatim = (ek: Record<string, any> = {}) => satimBaslik({
  BELGE_NO: "DSS2026000000827", ID: "DSS2026000000827", PARA_KODU: "USD", MIKTAR: 1280, KUR: 46.9, PaymentExchangeRate: 1280 / 60032,
  PayableAmount: 60032, LineExtensionAmount: 1280, LineExtensionAmountCurrency: "USD",
  TaxExclusiveAmount: 60032, TaxInclusiveAmount: 60032, TaxAmount: 120, TaxPercent: 0.2, TaxableAmount: 60032, ...ek,
});
/** Aynı fiş kurdan hariç: KMV tutarın üstüne (60.032 + 120 = 60.152) */
const kmvHaricSatim = (ek: Record<string, any> = {}) => kmvSatim({ TaxInclusiveAmount: 60152, PayableAmount: 60152, ...ek });
const toplamlarOf = (c: any) => {
  const t = c.LegalMonetaryTotal;
  return [t.LineExtensionAmount, t.TaxExclusiveAmount, t.TaxInclusiveAmount, t.PayableAmount].map(metinOf);
};

test("KMV kura dahil (ICE TEST 18.12 A2): vergi hariç = ödenecek − KMV, kur döviz ÷ vergi hariç (10 ondalık), döviz fişteki gibi, not var", () => {
  const g = girdi(kmvSatim());
  assert.equal(g.tutar.kmvKuraDahil, true);
  assert.deepEqual(
    [g.tutar.taxExclusiveAmount, g.tutar.vergiMatrahi, g.alisSatis.vergiMatrah, g.tutar.taxInclusiveAmount, g.tutar.payableAmount, g.tutar.vergiTutari],
    [59912, 59912, 59912, 60032, 60032, 120]
  );
  assert.equal(g.tutar.hesapKuru, 0.0213646682);
  assert.equal(g.tutar.tlKarsilikKuru, 46.9, "fişin görünen kuru değişmez");
  assert.deepEqual(edovizSurum2OnKontrol(g), { hatalar: [], uyarilar: [] });
  const c = ubl(g);
  assert.equal(c.PaymentExchangeRate.CalculationRate, "0.0213646682");
  assert.deepEqual(toplamlarOf(c), ["1280.00", "59912.00", "60032.00", "60032.00"]);
  assert.deepEqual([metinOf(c.TaxTotal.TaxAmount), metinOf(c.TaxTotal.TaxSubtotal.TaxableAmount)], ["120.00", "59912.00"]);
  assert.ok(notlarOf(c).includes("K.M.V. kura dahildir."));
  // Küçük ve büyük tutar (ICE TEST C1 / C2)
  const buyuk = girdi(kmvSatim({ PARA_KODU: "EUR", MIKTAR: 10000, KUR: 50.85, PayableAmount: 508500, LineExtensionAmount: 10000,
    TaxExclusiveAmount: 508500, TaxInclusiveAmount: 508500, TaxAmount: 1014.97, TaxableAmount: 508500 }));
  assert.deepEqual(toplamlarOf(ubl(buyuk)), ["10000.00", "507485.03", "508500.00", "508500.00"]);
  assert.deepEqual(edovizSurum2OnKontrol(buyuk).hatalar, []);
  const kucuk = girdi(kmvSatim({ MIKTAR: 15, KUR: 59, PayableAmount: 885, LineExtensionAmount: 15, TaxExclusiveAmount: 885,
    TaxInclusiveAmount: 885, TaxAmount: 2, TaxableAmount: 885 }));
  assert.deepEqual(toplamlarOf(ubl(kucuk)), ["15.00", "883.00", "885.00", "885.00"]);
  assert.equal(kucuk.tutar.hesapKuru, 0.0169875425);
});

test("KMV kurdan hariç (ICE TEST 18.12 B2): tutarlar aynen, kur döviz ÷ vergi hariç (eskiden ÷ ödenecek: 1.277,42 USD), 'kura dahildir' notu yok", () => {
  const g = girdi(kmvHaricSatim());
  assert.equal(g.tutar.kmvKuraDahil, undefined);
  assert.deepEqual([g.tutar.taxExclusiveAmount, g.tutar.taxInclusiveAmount, g.tutar.payableAmount], [60032, 60152, 60152]);
  assert.equal(g.tutar.hesapKuru, 0.0213219616);
  assert.deepEqual(edovizSurum2OnKontrol(g), { hatalar: [], uyarilar: [] });
  const c = ubl(g);
  assert.deepEqual(toplamlarOf(c), ["1280.00", "60032.00", "60152.00", "60152.00"]);
  assert.equal(c.PaymentExchangeRate.CalculationRate, "0.0213219616");
  assert.ok(!notlarOf(c).includes("K.M.V. kura dahildir."), notlarOf(c).join(" / "));
  // KMV'siz satışta ve alışta not eskisi gibi (ICE TEST D1 / D2)
  assert.ok(notlarOf(ubl(girdi(kmvSatim({ TaxAmount: 0, TaxPercent: 0, TaxableAmount: 0 })))).includes("K.M.V. kura dahildir."));
  assert.ok(notlarOf(ubl(girdi(alimBaslik()))).includes("K.M.V. kura dahildir."));
});

test("KMV: kuyruğa deploy'dan önce yazılmış girdi gönderimde aynı belgeyle gider; düzeltme ikinci kez uygulanmaz", () => {
  const yeni = girdi(kmvSatim());
  const eskiTutar: any = { ...yeni.tutar, taxExclusiveAmount: 60032, taxInclusiveAmount: 60032, vergiMatrahi: 60032, hesapKuru: 0.021322 };
  delete eskiTutar.kmvKuraDahil;
  const eski: EDovizGirdi = { ...yeni, alisSatis: { ...yeni.alisSatis, vergiMatrah: 60032 }, tutar: eskiTutar };
  assert.equal(edovizSurum2Ubl(eski), edovizSurum2Ubl(yeni));
  assert.deepEqual(edovizSurum2OnKontrol(eski), edovizSurum2OnKontrol(yeni));
  assert.deepEqual(edovizKmvDuzelt(yeni), yeni);
  assert.deepEqual(edovizKmvDuzelt(edovizKmvDuzelt(eski)), edovizKmvDuzelt(eski));
  // Kurdan hariç eski girdi (kur 1.280 ÷ 60.152 = 0,021279) de döviz 1.280,00 ile gider
  const haric = girdi(kmvHaricSatim());
  assert.equal(edovizSurum2Ubl({ ...haric, tutar: { ...haric.tutar, hesapKuru: 0.021279 } }), edovizSurum2Ubl(haric));
});

test("KMV ön kontrolü (GİB v1.4 kural 58 / 60): brüt biçimi dışındaki tutarsızlık ICE'ye gitmeden durur", () => {
  const h = (g: EDovizGirdi) => edovizSurum2OnKontrol(g).hatalar.join(" | ");
  assert.match(h(girdi(kmvSatim({ TaxExclusiveAmount: 60000 }))), /\+ KMV \(120\) vergi dahil tutara \(60032\) eşit değil/);
  assert.match(h(girdi(kmvSatim({ PayableAmount: 60100 }))), /ödenecek tutar \(60100\) vergi dahil tutara \(60032\) eşit olmalı/);
});

test("KMV önizleme (belge şablonu verisi): kura dahilde TL karşılığı 59.912, kur 46,81 (ICE görünümü gibi); kurdan hariçte 60.032 / 46,90", () => {
  const dahil = fisBelgeVerisi(kmvSatim(), "STFIS1", {}).tutar;
  assert.deepEqual([dahil.tl, dahil.bsmv, dahil.net, dahil.kur, dahil.usdKuru], [59912, 120, 60032, 46.80625, 1]);
  const haric = fisBelgeVerisi(kmvHaricSatim(), "STFIS1", {}).tutar;
  assert.deepEqual([haric.tl, haric.bsmv, haric.net, haric.kur], [60032, 120, 60152, 46.9]);
  const alis = fisBelgeVerisi(alimBaslik(), "ALFIS1", {}).tutar;
  assert.deepEqual([alis.tl, alis.net, alis.kur], [6550, 6550, 65.5]);
});

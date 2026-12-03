/**
 * e-Döviz önizleme PDF verisi (belgeVeri.ts) ve müşteri tamamlama (belge/edovizMusteri.ts) — veritabanı gerekmez.
 * Çalıştır: cd Backend && npx tsx --test scripts/edoviz-belge-veri-test.ts
 *
 * Gerçek vaka (03.12.2026, Didim Merkez, DAA2026000020441): 2.000 EUR alış, görünüm kuru 55,00, TL karşılığı 109.200
 * (= 54,60). Önizlemede "ABD Dolar Karşılığı 2.000,00 USD" (görünümün PricingExchangeRate'i EUR'da 1) ve "Uygulanan Kur
 * 55,00" basılıyordu; müşteri kimliği boş olduğu için gönderim "kimliksiz müşteri" diye duruyordu.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fisBelgeVerisi } from "../src/services/belge/belgeVeri.js";
import { belgeTlKuru, edovizMusteriKimligi, isimBeyanEdilmemisMi, unvanBol, usdKarsilikKuru } from "../src/services/belge/edovizMusteri.js";

const firma = {
  Supplier_PartyName: "LİKYA DÖVİZ A.Ş.", Supplier_StreetName: "Efeler Mah. Atatürk Bulv. No:10", Supplier_CitySubdivisionName: "Didim",
  Supplier_CityName: "Aydın", Supplier_CountryName: "Türkiye", Supplier_PartyIdentification: "1234567890",
};
const vaka = (ek: Record<string, any> = {}) => ({
  ...firma, BELGE_ID: 20441, FIS_TIPI: 0, BELGE_NO: "DAA2026000020441", ETTN: "8F79FEE2-C7C9-4EDC-B381-EDD3E6ED5F94",
  TARIH: "2026-12-02T10:00:00Z", UNVAN: "İSİM BEYAN EDİLMEMİŞTİR", Customer_PartyName: "İSİM BEYAN EDİLMEMİŞTİR",
  Customer_PartyIdentification: "GERCEKKISI", Customer_PartyIdentification_ID: "", Customer_PartyIdentification_PassportID: "",
  MIKTAR: 2000, PARA_KODU: "EUR", KUR: 55, PricingExchangeRate: 1, PaymentExchangeRate: 55,
  PayableAmount: 2000, LineExtensionAmount: 109200, TaxExclusiveAmount: 109200, TaxInclusiveAmount: 109200, TaxAmount: 0,
  FIS_GISE_USD_KURU: 47, VEZNE_KODU: "02", ISTATISTIK_NO: "9249",
  ...ek,
});
const veri = (b: Record<string, any>) => fisBelgeVerisi(b, b.FIS_TIPI === 1 ? "STFIS1" : "ALFIS1", { onizleme: true });

test("USD karşılığı paritedir: 2.000 EUR × (54,60 / 47) — görünümün PricingExchangeRate'i (1) kullanılmaz", () => {
  const v = veri(vaka());
  assert.equal(v.tutar.usdKuru, 1.161702);
  assert.equal(v.tutar.usdKarsiligi, 2323.4);
  // USD fişte 1
  assert.equal(veri(vaka({ PARA_KODU: "USD", FIS_GISE_USD_KURU: 47 })).tutar.usdKarsiligi, 2000);
  // Gişe kuru yoksa yanlış değer basılmaz (0); şablon örneğindeki açık DOLAR_KARSILIK_KURU kullanılır
  assert.equal(veri(vaka({ FIS_GISE_USD_KURU: null })).tutar.usdKarsiligi, 0);
  assert.equal(veri(vaka({ FIS_GISE_USD_KURU: null, DOLAR_KARSILIK_KURU: 1.08 })).tutar.usdKarsiligi, 2160);
  assert.equal(usdKarsilikKuru("usd", 0, 0), 1);
  assert.equal(usdKarsilikKuru("GBP", 65.5, 51.2), 1.279297);
});

test("Uygulanan kur tutarlardan: TL karşılığı nominal kurla tutmuyorsa 109.200 / 2.000 = 54,60 (ICE'ye giden hesap kuru)", () => {
  const v = veri(vaka());
  assert.equal(v.tutar.kur, 54.6);
  assert.equal(v.tutar.tl, 109200);
  // Tutuyorsa görünümün kuru aynen kalır (kuruş yuvarlaması kadar fark sorun değil)
  assert.equal(veri(vaka({ KUR: 54.6 })).tutar.kur, 54.6);
  assert.equal(veri(vaka({ MIKTAR: 37, PayableAmount: 37, KUR: 33.3665, LineExtensionAmount: 1234.56, TaxExclusiveAmount: 1234.56, TaxInclusiveAmount: 1234.56 })).tutar.kur, 33.3665);
  // Satım: TL karşılığı TaxExclusive, LineExtension döviz; görünüm kuru ters (TRY→döviz) gelse de TL kuru basılır (GİB satım XSLT: 1 / kur)
  const s = veri(vaka({ FIS_TIPI: 1, BELGE_NO: "DSS2026000007525", MIKTAR: 50, KUR: 0.017762, PayableAmount: 2815, LineExtensionAmount: 50,
    TaxExclusiveAmount: 2815, TaxInclusiveAmount: 2815 }));
  assert.equal(s.tutar.kur, 56.3);
});

test("belgeTlKuru: kur kuruş sayısı 0 iken TL'den hesaplanıp yuvarlanan kur (DovizFisiPage toFixed(0)) tutardan geri bulunur", () => {
  // Fişte TL 109.200 yazıldı, kur (109.200 / 2.000).toFixed(0) = 55 kaydedildi
  assert.equal(belgeTlKuru(55, 2000, 109200), 54.6);
  // Tutuyorsa nominal kur korunur (kuruş yuvarlaması: 37 × 33,3665 = 1.234,5605 ≈ 1.234,56)
  assert.equal(belgeTlKuru(33.3665, 37, 1234.56), 33.3665);
  assert.equal(belgeTlKuru(56.2, 2800, 157360), 56.2);
  // Yuvarlanan TL ise (1 TL'den az fark) kur korunur: 5 × 43,5 = 217,5 → 218 (ICE TEST N vakası, hesap kuru ayrıca 43,6)
  assert.equal(belgeTlKuru(43.5, 5, 218), 43.5);
  // Kur 4 haneye yuvarlanmış büyük işlem: 100.000 × 36,12347 = 3.612.347; kaydedilen 36,1235 → 3 TL fark → tutardan
  assert.equal(belgeTlKuru(36.1235, 100000, 3612347), 36.12347);
  // Tutar yoksa nominal
  assert.equal(belgeTlKuru(55, 2000, 0), 55);
  // 3 USD → 145,52 TL, kur 49 kaydedilmiş → 48,506667
  assert.equal(belgeTlKuru(49, 3, 145.52), 48.506667);
});

test("Önizlemede kimliksiz müşteri gönderilecek belgedeki gibi: TCKN 11111111111, İSİM BEYAN EDİLMEMİŞTİR, müessese adresi", () => {
  const v = veri(vaka());
  assert.equal(v.musteri.kimlikNo, "11111111111");
  assert.equal(v.musteri.kimlikEtiketi, "TCKN");
  assert.equal(v.musteri.unvan, "İSİM BEYAN EDİLMEMİŞTİR");
  assert.equal(v.musteri.adSoyad, "", "isimsizde ad soyad ayrıca basılmaz");
  assert.deepEqual([v.musteri.adres, v.musteri.ilce, v.musteri.sehir, v.musteri.ulke], ["Efeler Mah. Atatürk Bulv. No:10", "Didim", "Aydın", "Türkiye"]);
  assert.equal(v.musteri.musteriTuru, "GERCEKKISI");
});

test("Müşteri tamamlama kuralları (örnek XML'ler: Sebat isimli / isimsiz alım-satım)", () => {
  for (const u of ["", "İsim beyan edilmemiştir", "İSİM BEYAN EDİLMEMİŞTİR.", "Isim beyan edilmemistir", " isim  beyan edilmemiştir "]) {
    assert.ok(isimBeyanEdilmemisMi(u), u);
  }
  assert.ok(!isimBeyanEdilmemisMi("AHMET YILMAZ"));
  assert.deepEqual(unvanBol("NUREDDIN IRFAN KARACA TOPTAN ALTIN TICARETI"), { ad: "NUREDDIN IRFAN KARACA TOPTAN ALTIN", soyad: "TICARETI" });
  assert.deepEqual(unvanBol("CEM"), { ad: "CEM", soyad: "." });

  // İsimsiz (SBT2026000160798 / SBA2026000122880)
  const isimsiz = edovizMusteriKimligi(vaka());
  assert.deepEqual(
    [isimsiz.vknTckn, isimsiz.musteriTuru, isimsiz.unvan, isimsiz.ad, isimsiz.soyad, isimsiz.uyruk],
    ["11111111111", "GERCEKKISI", "İSİM BEYAN EDİLMEMİŞTİR", "İSİM BEYAN", "EDİLMEMİŞTİR", "TR"]
  );
  assert.ok(isimsiz.tamamlanan.includes("TCKN") && isimsiz.tamamlanan.includes("Adres"));

  // İsimli, her şey dolu (SBA2026000122780): dokunulmaz
  const dolu = edovizMusteriKimligi(vaka({
    Customer_PartyIdentification_ID: "13663990984", Customer_PartyName: "VOLKAN ZERMAN", Customer_Person_FirstName: "VOLKAN",
    Customer_Person_FamilyName: "ZERMAN", Customer_Person_NationalityID: "TR", Customer_StreetName: "TEPEKÖY MAH.NO:6",
    Customer_CitySubdivisionName: "SARAYKÖY", Customer_CityName: "DENİZLİ", Customer_CountryName: "Türkiye",
  }));
  assert.deepEqual([dolu.vknTckn, dolu.ad, dolu.soyad, dolu.adres, dolu.ilce, dolu.sehir], ["13663990984", "VOLKAN", "ZERMAN", "TEPEKÖY MAH.NO:6", "SARAYKÖY", "DENİZLİ"]);
  assert.deepEqual(dolu.tamamlanan, []);

  // VKN'li tüzel: Person istenmez, ad/soyad uydurulmaz
  const tuzel = edovizMusteriKimligi(vaka({ Customer_PartyIdentification_ID: "4690567186", Customer_PartyName: "ÖRNEK KUYUMCULUK LTD", UNVAN: "" }));
  assert.deepEqual([tuzel.vknTckn, tuzel.musteriTuru, tuzel.ad, tuzel.soyad], ["4690567186", "TUZELKISI", "", ""]);

  // Müşteri başka ilde, ilçe boş: il korunur, ilçe MERKEZ (müessesenin ilçesi başka ile yazılmaz)
  const baskaIl = edovizMusteriKimligi(vaka({ Customer_PartyIdentification_ID: "13663990984", Customer_PartyName: "VOLKAN ZERMAN", Customer_CityName: "DENİZLİ" }));
  assert.deepEqual([baskaIl.ilce, baskaIl.sehir], ["MERKEZ", "DENİZLİ"]);

  // Görünümün boş parçalardan birleştirdiği adres ("  No:  Kapı No:") boş sayılır
  const bosAdres = edovizMusteriKimligi(vaka({ Customer_StreetName: "  No:  Kapı No:" }));
  assert.equal(bosAdres.adres, "Efeler Mah. Atatürk Bulv. No:10");

  // Yabancı kimlik no (99…) uyruğu tahmin edilmez
  assert.equal(edovizMusteriKimligi(vaka({ Customer_PartyIdentification_ID: "99123456789", Customer_PartyName: "JOHN SMITH" })).uyruk, "");
});

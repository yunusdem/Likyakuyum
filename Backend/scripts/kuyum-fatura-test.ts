/**
 * Kuyum faturası (docs/EBANKA_FATURALANDIRMA_YOL_HARITASI.md EF7, EF8, EF13, EF16, U3–U5) — çevrimdışı test.
 * Gerçek ICE veya SQL bağlantısı kullanılmaz. Çalıştırma: npx tsx --test scripts/kuyum-fatura-test.ts
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  birimFiyatCoz,
  ebankaGiderGirdisi,
  ebankaSatisGirdisi,
  fiyatOndaligi,
  iscilikCoz,
  iscilikSatiri,
  iscilikSatirAdi,
  iscilikSizSatir,
  kuyumSatirAdi,
  kuyumSatirGrubu,
  kuyumSatisCoz,
  kuyumUblSatirlari,
  sarrafKuyumCoz,
  yalnizYazisi,
} from "../src/services/kuyumFatura.js";
import { buildInvoiceXml, hesapla, UblTaraf } from "../src/services/ice/ubl/invoiceBuilder.js";
import { buildGiderPusulasiXml, hesaplaGiderPusulasi, xsltFaturaKokuneUyarla } from "../src/services/ice/ubl/giderPusulasiBuilder.js";
import { sarrafFaturaGirdisi, sarrafGiderGirdisi, sarrafIrsaliyeBilgisi, sarrafSatirKdvleri } from "../src/services/ebelgeSarraf.js";
import { sarrafFaturaGorunumu } from "../src/services/belge/fisCiktiVeri.js";

const r2 = (n: number) => Math.round(n * 100) / 100;
const gonderici: UblTaraf = { vknTckn: "1234567890", unvan: "DENEME KUYUMCULUK", il: "KAHRAMANMARAŞ", ilce: "DULKADİROĞLU", vergiDairesi: "AKSU" };
const alici: UblTaraf = { vknTckn: "31198708850", unvan: "MUHAMMED BAHRİ GÖDEOĞLU", ad: "MUHAMMED BAHRİ", soyad: "GÖDEOĞLU", il: "KAHRAMANMARAŞ", ilce: "ONİKİŞUBAT", adres: "YAMAÇTEPE MAH." };

// Deterministik rastgele (testler her çalıştırmada aynı)
let tohum = 20261031;
const rastgele = () => ((tohum = (tohum * 1103515245 + 12345) % 2147483648) / 2147483648);

test("işçilik çözücü: bulduğu her değer kuruşu kuruşuna tutar, boşluklar ~%17", () => {
  let bos = 0;
  for (let k = 1; k <= 100000; k++) {
    const kalan = k / 100;
    const m = iscilikCoz(kalan, 20);
    if (m === null) { bos++; continue; }
    assert.ok(m >= 0);
    assert.equal(r2(m + r2((m * 20) / 100)), kalan, `kalan ${kalan}`);
  }
  assert.ok(bos > 10000 && bos < 25000, `boş ${bos}`);
  assert.equal(iscilikCoz(0, 20), 0);
  assert.equal(iscilikCoz(12.34, 0), 12.34);
  assert.equal(iscilikCoz(-1, 20), null);
});

test("Kütükçü e-Fatura örneği: 3,9 gr × 5.706 → işçilik 346,60 + KDV 69,32 = 22.669,32", () => {
  const c = kuyumSatisCoz([{ ad: "22 ayar altın", miktar: 3.9, birimKodu: "GRM", birimFiyat: 5706 }], 22669.32, 20);
  assert.equal(c.altinlar[0].tutar, 22253.4);
  assert.deepEqual(c.iscilik, { matrah: 346.6, oran: 20, kdv: 69.32 });
  assert.equal(c.fiyatKaydi, null);
});

test("Kütükçü e-Arşiv örneği: 43,66 gr × 5.706 → işçilik 876,04 + KDV 175,21 = 250.175,21", () => {
  const c = kuyumSatisCoz([{ ad: "22 ayar altın", miktar: 43.66, birimKodu: "GRM", birimFiyat: 5706 }], 250175.21, 20);
  assert.equal(c.altinlar[0].tutar, 249123.96);
  assert.deepEqual(c.iscilik, { matrah: 876.04, oran: 20, kdv: 175.21 });
});

test("EF8: 1500 TL gelen para → fatura toplamı 1500,00 (2000 rastgele durum, fiyat en çok birkaç kuruş kayar)", () => {
  for (let i = 0; i < 2000; i++) {
    const gram = r2(0.01 + rastgele() * 300);
    const fiyat = r2(1000 + rastgele() * 6000);
    const altin = r2(gram * fiyat);
    const hedef = r2(altin + rastgele() * altin * 0.05 + (i % 7 === 0 ? 0 : 0.01));
    const c = kuyumSatisCoz([{ ad: "22 ayar altın", miktar: gram, birimKodu: "GRM", birimFiyat: fiyat }], hedef, i % 5 === 0 ? 10 : 20);
    const ozet = hesapla(kuyumUblSatirlari(c));
    assert.equal(ozet.odenecekTutar, hedef, `durum ${i}: ${gram} gr × ${fiyat} → ${hedef}`);
    // Kayma sınırlı: fiyat en çok 10 kuruş, ya da fiyat aynı kalıp en çok 5 kuruş satır iskontosu
    if (c.fiyatKaydi) assert.ok(Math.abs(c.fiyatKaydi.yeni - c.fiyatKaydi.eski) <= 0.101, `kayma ${JSON.stringify(c.fiyatKaydi)} ${gram} gr`);
    assert.ok((c.altinlar[0].iskonto || 0) <= 0.05);
  }
});

test("U4: gram 6'nın katıysa fiyat kaydırmak yetmez → 1 kuruş iskonto, fiyat aynı, toplam tam", () => {
  const c = kuyumSatisCoz([{ ad: "22 ayar altın", miktar: 6, birimKodu: "GRM", birimFiyat: 5000 }], 30000.03, 20);
  assert.equal(c.fiyatKaydi, null);
  assert.equal(c.altinlar[0].iskonto, 0.01);
  assert.equal(c.altinlar[0].birimFiyat, 5000);
  assert.equal(hesapla(kuyumUblSatirlari(c)).odenecekTutar, 30000.03);
  for (const gram of [6, 12, 18, 300, 1.2, 0.6]) {
    for (let k = 1; k <= 60; k++) {
      const hedef = r2(gram * 5000 + k / 100);
      assert.equal(hesapla(kuyumUblSatirlari(kuyumSatisCoz([{ ad: "x", miktar: gram, birimKodu: "GRM", birimFiyat: 5000 }], hedef, 20))).odenecekTutar, hedef, `${gram} gr ${hedef}`);
    }
  }
});

test("EF9: altın tutarı gelen parayı aşarsa hata", () => {
  assert.throws(() => kuyumSatisCoz([{ ad: "22 ayar altın", miktar: 0.285, birimKodu: "GRM", birimFiyat: 5746.03 }], 1500, 20), /aşıyor/);
});

test("Birden çok altın satırı + tek işçilik satırı", () => {
  const c = kuyumSatisCoz(
    [
      { ad: "22 ayar altın", miktar: 10, birimKodu: "GRM", birimFiyat: 5700 },
      { ad: "14 ayar altın", miktar: 5.25, birimKodu: "GRM", birimFiyat: 3650.5 },
      { ad: "Çeyrek Altın", miktar: 2, birimKodu: "C62", birimFiyat: 9500 },
    ],
    100000,
    20
  );
  const satirlar = kuyumUblSatirlari(c);
  assert.equal(satirlar.length, 4);
  assert.equal(satirlar[3].ad, "22 ayar altın, 14 ayar altın işçilik"); // EF39: işçilik satırı ürünün tam adıyla
  // EF39: tek işçilik gram satırlarının toplam gramıyla (10 + 5,25 = 15,25 Gram), fiyat işçilik ÷ gram
  assert.deepEqual([satirlar[3].miktar, satirlar[3].birimKodu, satirlar[3].birimFiyat], [15.25, "GRM", birimFiyatCoz(15.25, c.iscilik!.matrah)]);
  assert.equal(hesapla(satirlar).satirlar[3].matrah, c.iscilik!.matrah);
  assert.equal(hesapla(satirlar).odenecekTutar, 100000);
});

test("Ayar adı: ürün adı, has oranı, milyem; gümüş kendi adıyla", () => {
  assert.equal(kuyumSatirAdi({ ad: "22 AYAR BİLEZİK" }), "22 ayar altın");
  assert.equal(kuyumSatirAdi({ ad: "KOLYE", hasOrani: 0.585 }), "14 ayar altın");
  assert.equal(kuyumSatirAdi({ ad: "HURDA", hasOrani: 0, milyem: 0.916 }), "22 ayar altın");
  assert.equal(kuyumSatirAdi({ ad: "HAS ALTIN", hasOrani: 0.995 }), "24 ayar altın");
  assert.equal(kuyumSatirAdi({ ad: "925 GÜMÜŞ KOLYE", hasOrani: 0.925 }), "925 GÜMÜŞ KOLYE");
  assert.equal(kuyumSatirAdi({ ad: "ÖZEL ÜRÜN", milyem: 0.95 }), "ÖZEL ÜRÜN");
});

test("İşçiliksiz satır: gram aynen kalır; 2 haneli fiyat tutmazsa fiyat ondalıklı (17.12.2026, eskiden 1 adet)", () => {
  const tam = iscilikSizSatir({ ad: "22 ayar altın", miktar: 3.9, birimKodu: "GRM", birimFiyat: 0 }, 22253.4);
  assert.deepEqual([tam.miktar, tam.birimKodu, tam.birimFiyat, tam.tutar], [3.9, "GRM", 5706, 22253.4]);
  const kesirli = iscilikSizSatir({ ad: "22 ayar altın", miktar: 3.9, birimKodu: "GRM", birimFiyat: 0 }, 22253.41);
  assert.deepEqual([kesirli.ad, kesirli.miktar, kesirli.birimKodu, kesirli.birimFiyat, kesirli.tutar], ["22 ayar altın", 3.9, "GRM", 5706.003, 22253.41]);
});

test("Yazıyla tutar: Kütükçü örneği", () => {
  assert.equal(yalnizYazisi(22669.32), "YALNIZ YİRMİİKİBİNALTIYÜZALTMIŞDOKUZ TÜRK LİRASI OTUZİKİ KURUŞ");
  assert.equal(yalnizYazisi(1500), "YALNIZ BİNBEŞYÜZ TÜRK LİRASI");
});

test("e-Banka satış girdisi: ÖZELMATRAH, altın %0 + 805, işçilik %20, toplam = gelen para; XML üretilir", () => {
  const { girdi, cozum } = ebankaSatisGirdisi(
    { altinlar: [{ ad: "22 ayar altın", miktar: 0.26, birimKodu: "GRM", birimFiyat: 5746.03 }], iscilikKdvOrani: 20 },
    1500,
    { belgeNo: "KKA2026000000001", tarih: "2026-10-31", alici, odemeNotu: "Garanti BBVA" }
  );
  assert.equal(girdi.faturaTipi, "OZELMATRAH");
  assert.equal(girdi.gorunum, "KUYUM");
  assert.deepEqual(girdi.notlar, ["YALNIZ BİNBEŞYÜZ TÜRK LİRASI", "Ödeme Notu: Garanti BBVA"]);
  assert.equal(girdi.satirlar[0].istisnaKodu, "805");
  assert.equal(girdi.satirlar[0].kdvOrani, 0);
  assert.equal(girdi.satirlar[1].kdvOrani, 20);
  assert.ok(cozum.iscilik);
  const { xml, ozet } = buildInvoiceXml({ ...girdi, senaryo: "EARSIVFATURA", gonderici });
  assert.equal(ozet.odenecekTutar, 1500);
  assert.match(xml, /<cbc:InvoiceTypeCode>OZELMATRAH<\/cbc:InvoiceTypeCode>/);
  assert.match(xml, /<cbc:Percent>0<\/cbc:Percent>.*?<cbc:TaxExemptionReasonCode>805<\/cbc:TaxExemptionReasonCode>/s);
  assert.match(xml, /<cbc:PayableAmount currencyID="TRY">1500.00<\/cbc:PayableAmount>/);
  // Kütükçü şablonu Base64 ek olarak (EF19, U7)
  assert.match(xml, /filename="KKA2026000000001\.xslt"/);
});

test("ÖZELMATRAH tipinde ne özel matrah ne 805 %0 satırı varsa doğrulama durdurur", () => {
  assert.throws(
    () => buildInvoiceXml({ belgeNo: "KKA2026000000001", tarih: "2026-10-31", senaryo: "EARSIVFATURA", faturaTipi: "OZELMATRAH", gonderici, alici, satirlar: [{ ad: "işçilik", miktar: 1, birimFiyat: 100, kdvOrani: 20 }] }),
    /özel matrah/
  );
});

test("e-Banka gider pusulası: işçiliksiz tek satır / işçilikli iki satır, toplam = ödenen; VKN'li satıcı reddedilir", () => {
  const ortak = { belgeNo: "GDR2026000000001", tarih: "2026-10-31", alici: { ...alici, unvan: "" } };
  const tek = ebankaGiderGirdisi({ altin: { ad: "22 Ayar Altın", miktar: 0.26, birimKodu: "GRM", birimFiyat: 5746.03, milyem: 0.916 } }, 1500, ortak);
  assert.equal(tek.satirlar.length, 1);
  assert.equal(tek.satirlar[0].ad, "22 AYAR ALTIN (Milyem 916, Has 0,238 gr)");
  assert.equal(tek.vergiTuruKodu, "0003");
  assert.equal(hesaplaGiderPusulasi(tek.satirlar, "0003").odenecekTutar, 1500);
  const iki = ebankaGiderGirdisi({ altin: { ad: "22 Ayar Altın", miktar: 0.25, birimKodu: "GRM", birimFiyat: 5746.03 }, iscilik: 63.49 }, 1500, ortak);
  assert.equal(iki.satirlar.length, 2);
  assert.equal(iki.satirlar[1].ad, "22 AYAR ALTIN İŞÇİLİK"); // EF39: ürünün tam adı
  // EF39: işçilik altının gramıyla (0,25 Gram), fiyat işçilik ÷ gram (63,49 ÷ 0,25 = 253,96)
  assert.deepEqual([iki.satirlar[1].miktar, iki.satirlar[1].birimKodu, iki.satirlar[1].birimFiyat], [0.25, "GRM", 253.96]);
  assert.equal(hesaplaGiderPusulasi(iki.satirlar, "0003").odenecekTutar, 1500);
  const { xml: ikiXml, ozet } = buildGiderPusulasiXml({ ...iki, gonderici });
  assert.equal(ozet.odenecekTutar, 1500);
  giderSaglamasi(ikiXml, 1500, "e-Banka gider işçilikli");
  assert.throws(() => ebankaGiderGirdisi({ altin: { ad: "x", miktar: 1, birimKodu: "GRM", birimFiyat: 1 } }, 1500, { ...ortak, alici: { ...alici, vknTckn: "1234567890" } }), /Mükellef/);
  for (let i = 0; i < 1000; i++) {
    const gram = r2(0.01 + rastgele() * 200);
    const hedef = r2(10 + rastgele() * 500000);
    const g = ebankaGiderGirdisi({ altin: { ad: "22 Ayar Altın", miktar: gram, birimKodu: "GRM", birimFiyat: 1 } }, hedef, ortak);
    assert.equal(hesaplaGiderPusulasi(g.satirlar, "0003").odenecekTutar, hedef, `${gram} gr → ${hedef}`);
    // Altının fiyatı belgeye tutarı tam verecek kadar ondalıkla yazılır (eskiden 6 hane hesaplanıp 2 hane yazılıyordu)
    if (i % 10 === 0) giderSaglamasi(buildGiderPusulasiXml({ ...g, gonderici }).xml, hedef, `e-Banka gider ${gram} gr → ${hedef}`);
  }
});

test("Sarraf satış fişi (EF16): KDV'li fiş → altın satırları + tek işçilik, toplam fiş toplamı; KDV'siz fiş → yalnız altın", () => {
  const baslik = { SARRAF_FISI_ID: 1, TIP: 1, BELGE_TURU: 1, TARIH: "2026-10-31T10:00:00Z", UNVAN: "ALİM CAN KAPTANOĞLU", VERGI_KIMLIK_NO: "39685429264", IL_ADI: "KAHRAMANMARAŞ", ILCE_ADI: "ONİKİŞUBAT", KDV_ORANI: 20, KDV: 500 };
  const satirlar = [
    { SATIR_NO: 1, URUN_ADI: "22 AYAR BİLEZİK", URUN_BIRIM: 1, MIKTAR: 12.5, ADET: 1, ISCILIK_HAS_GRAM: 0.4, TUTAR: 72632.29, MILYEM: 0.916, PARA_HAS_ORANI: 0.916, URUN_TIPI: 1 },
    { SATIR_NO: 2, URUN_ADI: "ÇEYREK ALTIN", URUN_BIRIM: 0, MIKTAR: 2, ADET: 2, ISCILIK_HAS_GRAM: 0, TUTAR: 19000, MILYEM: 0, PARA_HAS_ORANI: 0, URUN_TIPI: 3 },
  ];
  const kdvler = sarrafSatirKdvleri(baslik, satirlar);
  const c = sarrafKuyumCoz(satirlar, kdvler, 20);
  assert.equal(c.altinlar[0].ad, "22 ayar altın");
  assert.equal(c.altinlar[1].ad, "ÇEYREK ALTIN");
  assert.equal(c.altinlar[1].birimKodu, "C62");
  assert.equal(c.iscilik?.oran, 20);
  assert.ok(Math.abs((c.iscilik?.kdv || 0) - 500) <= 0.05);
  const girdi = sarrafFaturaGirdisi({ baslik, satirlar }, "KKA2026000000002");
  assert.equal(girdi.senaryo, "TICARIFATURA");
  assert.equal(girdi.faturaTipi, "OZELMATRAH");
  const { ozet } = buildInvoiceXml({ ...girdi, gonderici });
  assert.equal(ozet.odenecekTutar, 91632.29);

  const kdvsiz = sarrafFaturaGirdisi({ baslik: { ...baslik, KDV: 0, KDV_ORANI: 0, VERGI_KIMLIK_NO: "" }, satirlar: [{ ...satirlar[0], MIKTAR: 36, TUTAR: 212850, ISCILIK_HAS_GRAM: 0 }] }, "KKA2026000000003");
  assert.equal(kdvsiz.senaryo, "EARSIVFATURA");
  assert.equal(kdvsiz.satirlar.length, 1);
  assert.deepEqual([kdvsiz.satirlar[0].miktar, kdvsiz.satirlar[0].birimFiyat, kdvsiz.satirlar[0].istisnaKodu], [36, 5912.5, "805"]);
  assert.equal(buildInvoiceXml({ ...kdvsiz, gonderici }).ozet.odenecekTutar, 212850);
});

test("Perakende alış (EF18): kuyum adı, 0003 %0, KDV'li fiş onaysız durur, onayla ödenen tutar", async () => {
  const { perakendeKuyumGiderGirdisi } = await import("../src/services/ebelgePerakende.js");
  const baslik = { FATURA_ID: 5, FATURA_NO: "GDR2026000000005", TARIH: "2026-10-31T09:00:00Z", FATURA_TIPI: 0, ALICI_VKN_TCKN: "39685429264", ALICI_UNVAN: "ALİM CAN KAPTANOĞLU", IL: "KAHRAMANMARAŞ", ILCE: "ONİKİŞUBAT", ADRES: "NECİPFAZIL MAH.", GENEL_TOPLAM: 66512.5 };
  const satir = { SATIR_NO: 1, URUN_ADI: "Bilezik", AYAR: "22", MIKTAR: 11.5, BIRIM: "Gram", GRAM: 11.5, HAS_GRAM: 10.534, TUTAR: 66512.5, KDV_ORANI: 0, KDV_TUTARI: 0 };
  const g = perakendeKuyumGiderGirdisi({ baslik, satirlar: [satir] });
  assert.equal(g.satirlar[0].ad, "BİLEZİK 22 AYAR (Milyem 916, Has 10,534 gr)");
  assert.equal(g.vergiTuruKodu, "0003");
  assert.equal(hesaplaGiderPusulasi(g.satirlar, "0003").odenecekTutar, 66512.5);
  const kdvli = { baslik: { ...baslik, GENEL_TOPLAM: 66612.5 }, satirlar: [{ ...satir, KDV_ORANI: 20, KDV_TUTARI: 100 }] };
  assert.throws(() => perakendeKuyumGiderGirdisi(kdvli), /onay/);
  assert.equal(hesaplaGiderPusulasi(perakendeKuyumGiderGirdisi(kdvli, { kdvSifir: true }).satirlar, "0003").odenecekTutar, 66612.5);
  assert.throws(() => perakendeKuyumGiderGirdisi({ baslik: { ...baslik, ALICI_VKN_TCKN: "1234567890" }, satirlar: [satir] }), /Mükellef/);
});

test("Perakende satış (EF17, EF27): satırlar aynı, Kuyum görünümü + yazıyla tutar; Ticari satışta görünüm yok", async () => {
  const { perakendeSatisGirdisi } = await import("../src/services/ebelgeKaynak.service.js");
  const baslik = { FATURA_ID: 6, FATURA_NO: "EAR2026000000006", TARIH: "2026-10-31T09:00:00Z", FATURA_TIPI: 1, ALICI_VKN_TCKN: "", GENEL_TOPLAM: 1200, E_FATURA_KDV_MUAFIYET_KODU: "350", E_FATURA_KDV_MUAFIYET_ADI: "Diğer" };
  const satir = { SATIR_NO: 1, URUN_ADI: "Saat", MIKTAR: 1, BIRIM: "Adet", BIRIM_FIYAT: 1000, TUTAR: 1000, KDV_ORANI: 20, KDV_TUTARI: 200 };
  const g = perakendeSatisGirdisi({ baslik, satirlar: [satir] });
  assert.equal(g.gorunum, "KUYUM");
  assert.deepEqual(g.notlar, ["YALNIZ BİNİKİYÜZ TÜRK LİRASI"]);
  assert.equal(g.faturaTipi, "SATIS");
  assert.equal(perakendeSatisGirdisi({ baslik: { ...baslik, FIS_KAYNAGI: 1 }, satirlar: [satir] }).gorunum, undefined);
});

test("KDV kodu (EF29–EF34): 805 / 808 ön değer, başka kod tüm satırlara, koda göre fatura tipi", async () => {
  const { satirKodu, kuyumFaturaTipi } = await import("../src/services/kuyumKodlari.js");
  assert.deepEqual([satirKodu(null, false), satirKodu("", true), satirKodu("805", true), satirKodu("230", true), satirKodu("230", false)], ["805", "808", "808", "230", "230"]);
  assert.deepEqual([kuyumFaturaTipi(["805", "808"]), kuyumFaturaTipi(["230"]), kuyumFaturaTipi(["805", "230"])], ["OZELMATRAH", "ISTISNA", null]);

  const baslik = { SARRAF_FISI_ID: 9, TIP: 1, BELGE_TURU: 1, TARIH: "2026-10-31T10:00:00Z", UNVAN: "ALİM CAN KAPTANOĞLU", VERGI_KIMLIK_NO: "39685429264", IL_ADI: "KAHRAMANMARAŞ", ILCE_ADI: "ONİKİŞUBAT", KDV_ORANI: 20, KDV: 300 };
  const satirlar = [
    { SATIR_NO: 1, URUN_ADI: "22 AYAR BİLEZİK", URUN_BIRIM: 1, MIKTAR: 10, ADET: 1, ISCILIK_HAS_GRAM: 0.3, TUTAR: 60000, MILYEM: 0.916, PARA_HAS_ORANI: 0.916, URUN_TIPI: 1 },
    { SATIR_NO: 2, URUN_ADI: "925 GÜMÜŞ KOLYE", URUN_BIRIM: 1, MIKTAR: 20, ADET: 1, ISCILIK_HAS_GRAM: 0.1, TUTAR: 2000, MILYEM: 0.925, PARA_HAS_ORANI: 0.925, URUN_TIPI: 2 },
  ];
  // Altın + gümüş birlikte: ikisi de yazılır, altta iki ayrı istisna sebebi
  const g = sarrafFaturaGirdisi({ baslik, satirlar }, "KKA2026000000010");
  // İşçilik her altının altında (EF38): altın, işçilik, gümüş, işçilik
  assert.deepEqual([g.faturaTipi, g.satirlar.map((s) => s.istisnaKodu || "")], ["OZELMATRAH", ["805", "", "808", ""]]);
  assert.deepEqual(g.satirlar.map((s) => s.birimKodu), ["GRM", "GRM", "GRM", "GRM"]);
  const { xml, ozet } = buildInvoiceXml({ ...g, gonderici });
  assert.equal(ozet.odenecekTutar, 62000);
  assert.equal((xml.match(/<cbc:TaxExemptionReasonCode>/g) || []).length, 4); // 2 belge düzeyi + 2 satır
  assert.match(xml, /Gümüşten mamül/);
  // Fişte 230 seçili: tüm altın satırları 230, işçilik %20, tip İSTİSNA (Kütükçü yapısı)
  const ist = sarrafFaturaGirdisi({ baslik: { ...baslik, E_BELGE_ISTISNA_KODU: "230" }, satirlar }, "KKA2026000000011");
  assert.deepEqual([ist.faturaTipi, ist.satirlar.map((s) => s.istisnaKodu || "")], ["ISTISNA", ["230", "", "230", ""]]);
  assert.match(buildInvoiceXml({ ...ist, gonderici }).xml, /<cbc:InvoiceTypeCode>ISTISNA<\/cbc:InvoiceTypeCode>/);
  // e-Banka: satır başına kod; karışık kod reddedilir
  const ortak = { belgeNo: "KKA2026000000012", tarih: "2026-10-31", alici };
  assert.throws(() => ebankaSatisGirdisi({ altinlar: [{ ad: "x", miktar: 1, birimKodu: "GRM", birimFiyat: 100, kod: "805" }, { ad: "y", miktar: 1, birimKodu: "GRM", birimFiyat: 100, kod: "230" }], iscilikKdvOrani: 20 }, 250, ortak), /birlikte olamaz/);
  const { ebankaBelgeSemasi } = await import("../src/services/ebankaBelge.service.js");
  const p = ebankaBelgeSemasi.safeParse({ vomsisId: 1, alici: { vknTckn: "39685429264" }, satis: { altinlar: [{ ad: "x", miktar: 1, birimKodu: "GRM", birimFiyat: 1, kod: "999" }], iscilikKdvOrani: 20 } });
  assert.equal(p.success, false);
});

test("İşçilik (TL) sütunu (EF35): fişte KDV oranı yokken işçilik satırı sütundan, %20 KDV, toplam fiş toplamı (Kütükçü örneği)", () => {
  const baslik = { SARRAF_FISI_ID: 20, TIP: 1, BELGE_TURU: 1, TARIH: "2026-10-31T10:00:00Z", UNVAN: "MUHAMMED BAHRİ GÖDEOĞLU", VERGI_KIMLIK_NO: "31198708850", IL_ADI: "KAHRAMANMARAŞ", ILCE_ADI: "ONİKİŞUBAT", KDV_ORANI: null, KDV: 0 };
  const satir = { SATIR_NO: 1, URUN_ADI: "22 AYAR BİLEZİK", URUN_BIRIM: 1, MIKTAR: 3.9, ADET: 1, ISCILIK_HAS_GRAM: 0, TUTAR: 22669.32, MILYEM: 0.916, PARA_HAS_ORANI: 0.916, URUN_TIPI: 1, ISCILIK_TUTARI: 346.6 };
  const g = sarrafFaturaGirdisi({ baslik, satirlar: [satir] }, "KKF2026000000275");
  assert.equal(g.faturaTipi, "OZELMATRAH");
  // İşçilik altının gramıyla (EF39): 3,9 Gram × (346,60 ÷ 3,9) = 346,60
  assert.deepEqual(g.satirlar.map((s) => [s.ad, s.miktar, s.birimKodu, s.birimFiyat, s.kdvOrani, s.istisnaKodu || ""]),
    [["22 ayar altın", 3.9, "GRM", 5706, 0, "805"], ["22 ayar altın işçilik", 3.9, "GRM", birimFiyatCoz(3.9, 346.6), 20, ""]]);
  assert.equal(r2(3.9 * g.satirlar[1].birimFiyat), 346.6);
  const { ozet } = buildInvoiceXml({ ...g, gonderici });
  assert.deepEqual([ozet.kdvToplam, ozet.odenecekTutar], [69.32, 22669.32]);
  // Fişte oran varsa o oranla (eski fiş) — işçilik yine sütundan
  const g10 = sarrafFaturaGirdisi({ baslik: { ...baslik, KDV_ORANI: 10, KDV: 0 }, satirlar: [satir] }, "KKF2026000000276");
  assert.equal(g10.satirlar[1].kdvOrani, 10);
  assert.equal(buildInvoiceXml({ ...g10, gonderici }).ozet.odenecekTutar, 22669.32);
  // Sütun boş, KDV yok → tek altın satırı; iki satırdan biri dolu → işçilik kendi altınının altında (EF38)
  assert.equal(sarrafFaturaGirdisi({ baslik, satirlar: [{ ...satir, ISCILIK_TUTARI: 0, TUTAR: 22253.4 }] }, "KKF2026000000277").satirlar.length, 1);
  const iki = sarrafFaturaGirdisi({ baslik, satirlar: [satir, { ...satir, SATIR_NO: 2, ISCILIK_TUTARI: 0, TUTAR: 11412 , MIKTAR: 2 }] }, "KKF2026000000278");
  assert.deepEqual(iki.satirlar.map((s) => [s.ad, s.miktar, s.birimKodu, s.kdvOrani]),
    [["22 ayar altın", 3.9, "GRM", 0], ["22 ayar altın işçilik", 3.9, "GRM", 20], ["22 ayar altın", 2, "GRM", 0]]);
  assert.equal(buildInvoiceXml({ ...iki, gonderici }).ozet.odenecekTutar, 34081.32);
});

/* ==========================================================================
   Ondalıklı birim fiyat (17.12.2026): gram faturada aynen, işçilik fişte yazıldığı gibi, birim fiyat tutarı tam verecek kadar
   ondalıklı. Sağlama: XML'deki miktar × fiyat yazıları bu testin kendi tam sayı çarpımıyla (kayan nokta yok) yeniden hesaplanır.
   ========================================================================== */

/** Bağımsız sağlama: "37.07" × "5611.4108" → kuruş (yarım yukarı), BigInt ile */
const sagKurus = (miktarYazi: string, fiyatYazi: string): bigint => {
  const parca = (s: string) => {
    assert.match(s, /^\d+(\.\d+)?$/, `sayı yazısı bozuk: ${s}`);
    const [t, k = ""] = s.split(".");
    return { n: BigInt(t + k), h: k.length };
  };
  const a = parca(miktarYazi), b = parca(fiyatYazi);
  let n = a.n * b.n;
  let h = a.h + b.h;
  while (h < 2) { n *= 10n; h++; }
  const bol = 10n ** BigInt(h - 2);
  return (n + bol / 2n) / bol;
};
const kurusYazi = (s: string): bigint => sagKurus(s, "1");

/** Faturanın XML satırları: miktar, birim, fiyat ve tutar yazıları */
const xmlSatirlari = (xml: string) =>
  [...xml.matchAll(/<cac:InvoiceLine>([\s\S]*?)<\/cac:InvoiceLine>/g)].map((m) => {
    const s = m[1];
    const q = /<cbc:InvoicedQuantity unitCode="([^"]+)">([^<]+)</.exec(s)!;
    return {
      birim: q[1],
      miktar: q[2],
      tutar: /<cbc:LineExtensionAmount[^>]*>([^<]+)</.exec(s)![1],
      fiyat: /<cbc:PriceAmount[^>]*>([^<]+)</.exec(s)![1],
      ad: /<cbc:Name>([^<]*)</.exec(s)![1],
    };
  });

/** Bir faturanın sağlaması: her satırda miktar × fiyat = satır tutarı (tam ondalık), satırların toplamı + KDV = beklenen toplam */
const faturaSaglamasi = (xml: string, beklenenToplam: number, etiket: string) => {
  const satirlar = xmlSatirlari(xml);
  assert.ok(satirlar.length > 0, etiket);
  let toplam = 0n;
  for (const s of satirlar) {
    assert.ok((s.fiyat.split(".")[1] || "").length <= 8, `${etiket}: fiyat en çok 8 ondalık (${s.fiyat})`);
    assert.equal(sagKurus(s.miktar, s.fiyat), kurusYazi(s.tutar), `${etiket}: ${s.ad} ${s.miktar} ${s.birim} × ${s.fiyat} ≠ ${s.tutar}`);
    toplam += kurusYazi(s.tutar);
  }
  const kdv = /<cac:TaxTotal>\s*<cbc:TaxAmount[^>]*>([^<]+)</.exec(xml)![1];
  const odenecek = /<cbc:PayableAmount[^>]*>([^<]+)</.exec(xml)![1];
  assert.equal(toplam + kurusYazi(kdv), BigInt(Math.round(beklenenToplam * 100)), `${etiket}: satırlar + KDV ≠ fiş toplamı`);
  assert.equal(kurusYazi(odenecek), BigInt(Math.round(beklenenToplam * 100)), `${etiket}: ödenecek ≠ fiş toplamı`);
  return satirlar;
};

const fisBaslik = { SARRAF_FISI_ID: 30, TIP: 1, BELGE_TURU: 1, TARIH: "2026-12-15T05:40:00Z", UNVAN: "ÖRNEK KUYUMCULUK LTD. ŞTİ.", VERGI_KIMLIK_NO: "9876543217", IL_ADI: "İSTANBUL", ILCE_ADI: "FATİH", KDV_ORANI: null as number | null, KDV: 0 };

test("Toptan fiş (15.12 sorunu): 24 ayar 37,07 gr / 208.015 TL → 37,07 GRM × 5.611,4108, satır 208.015,00 (eskiden 1 Adet)", () => {
  const satir = { SATIR_NO: 1, URUN_ADI: "24 AYAR HAS ALTIN", URUN_BIRIM: 1, MIKTAR: 37.07, ADET: 0, ISCILIK_HAS_GRAM: 0, TUTAR: 208015, MILYEM: 0.995, PARA_HAS_ORANI: 0.995, URUN_TIPI: 1 };
  const g = sarrafFaturaGirdisi({ baslik: fisBaslik, satirlar: [satir] }, "EFA2026000005646");
  assert.equal(g.faturaTipi, "OZELMATRAH");
  assert.deepEqual(g.satirlar.map((s) => [s.ad, s.miktar, s.birimKodu, s.birimFiyat, s.birimFiyatOndalik]), [["24 ayar altın", 37.07, "GRM", 5611.4108, 4]]);
  const { xml, ozet } = buildInvoiceXml({ ...g, gonderici });
  assert.equal(ozet.odenecekTutar, 208015);
  assert.match(xml, /<cbc:InvoicedQuantity unitCode="GRM">37\.07<\/cbc:InvoicedQuantity>/);
  assert.match(xml, /<cbc:PriceAmount currencyID="TRY">5611\.4108<\/cbc:PriceAmount>/);
  assert.match(xml, /<cbc:LineExtensionAmount currencyID="TRY">208015\.00<\/cbc:LineExtensionAmount>/);
  assert.doesNotMatch(xml, /37,07 gr\)/);
  faturaSaglamasi(xml, 208015, "toptan 37,07 gr");
});

test("Büyük rakamlar, işçiliksiz: 20.000 fiş (0,001 gr – 100 kg, 1 TL – 2 milyar TL) → hep gram, fiyat ≤ 8 hane, kuruşu kuruşuna", () => {
  let tohumB = 17122026;
  const r = () => ((tohumB = (tohumB * 1103515245 + 12345) % 2147483648) / 2147483648);
  const haneSayilari = new Map<number, number>();
  for (let i = 0; i < 20000; i++) {
    // Gram: yarısı gerçekçi (0,01 – 5.000 gr), yarısı uç (100 kg'a kadar, 3 ondalık)
    const gram = i % 2 ? Math.round((0.01 + r() * 5000) * 100) / 100 : Math.round((0.001 + r() * 100000) * 1000) / 1000;
    // Tutar: gram × 1.000–10.000 TL'lik fiyat ± kuruş gürültüsü; her 7'de biri tamamen rastgele (2 milyara kadar)
    const tutar = i % 7 === 0 ? r2(1 + r() * 2e9) : r2(gram * (1000 + r() * 9000) + (r() - 0.5));
    if (!(tutar > 0)) continue;
    const satir = { SATIR_NO: 1, URUN_ADI: "22 AYAR BİLEZİK", URUN_BIRIM: 1, MIKTAR: gram, ADET: 0, ISCILIK_HAS_GRAM: 0, TUTAR: tutar, MILYEM: 0.916, PARA_HAS_ORANI: 0.916, URUN_TIPI: 1 };
    const c = sarrafKuyumCoz([satir], [0], 0);
    const a = c.altinlar[0];
    assert.deepEqual([a.miktar, a.birimKodu, a.ad, a.tutar], [gram, "GRM", "22 ayar altın", tutar], `${gram} gr / ${tutar}`);
    const ubl = kuyumUblSatirlari(c);
    const hane = ubl[0].birimFiyatOndalik ?? 2;
    haneSayilari.set(hane, (haneSayilari.get(hane) || 0) + 1);
    assert.equal(hesapla(ubl).odenecekTutar, tutar, `${gram} gr / ${tutar}`);
    // XML sağlaması her 10 fişte bir (XML kurmak yavaş); görünüm şablonu eklenmeden
    if (i % 10 === 0) {
      const g = sarrafFaturaGirdisi({ baslik: fisBaslik, satirlar: [satir] }, "EFA2026000000001");
      const satirlar = faturaSaglamasi(buildInvoiceXml({ ...g, gorunum: undefined, gonderici }).xml, tutar, `${gram} gr / ${tutar}`);
      assert.deepEqual([satirlar[0].birim, Number(satirlar[0].miktar)], ["GRM", gram]);
    }
  }
  console.log("  işçiliksiz fiyat ondalığı dağılımı:", Object.fromEntries([...haneSayilari].sort((x, y) => x[0] - y[0])));
});

test("Büyük rakamlar, İşçilik (TL) sütunu: 5.000 fiş (1–5 satır, 50 kg'a kadar, işçilik 1 milyon TL'ye kadar) → gram, işçilik altının gramıyla, her altının altında", () => {
  let tohumC = 1712;
  const r = () => ((tohumC = (tohumC * 1103515245 + 12345) % 2147483648) / 2147483648);
  let gramIscilik = 0;
  for (let i = 0; i < 5000; i++) {
    const oran = [20, 20, 20, 10, 1][i % 5];
    const satirSayisi = 1 + Math.floor(r() * 5);
    const satirlar = Array.from({ length: satirSayisi }, (_, j) => {
      const gram = j === 1 && i % 3 === 0 ? 0 : Math.round((0.01 + r() * (i % 4 ? 2000 : 50000)) * 100) / 100;
      const adet = gram ? 0 : 1 + Math.floor(r() * 40); // ara sıra adetli (çeyrek) satır
      // Satırın kuru (ekranın kaydettiği, 2–4 hane); üçte birinde kur yok (eski fiş) → altının gram fiyatına bölünür
      const kur = j % 3 === 2 ? 0 : Math.round((2000 + r() * 8000) * 10 ** (2 + (i % 3))) / 10 ** (2 + (i % 3));
      const altin = r2((gram || adet * 1.75) * (kur || 2000 + r() * 8000) + (i % 2 ? r() : 0));
      const tl = r() < 0.2 ? 0 : r2(r() * (i % 9 === 0 ? 1_000_000 : 5000));
      const tutar = r2(altin + tl + r2((tl * oran) / 100));
      return { SATIR_NO: j + 1, URUN_ADI: gram ? "22 AYAR BİLEZİK" : "ÇEYREK ALTIN", URUN_BIRIM: gram ? 1 : 0, MIKTAR: gram || adet, ADET: adet, ISCILIK_HAS_GRAM: 0, TUTAR: tutar, MILYEM: 0.916, PARA_HAS_ORANI: gram ? 0.916 : 0, URUN_TIPI: gram ? 1 : 3, SATIR_URUN_TIPI: gram ? 1 : 3, ISCILIK_TUTARI: tl, KUR: kur, _altin: altin };
    });
    const tlToplam = r2(satirlar.reduce((t, s) => t + s.ISCILIK_TUTARI, 0));
    const fisToplam = r2(satirlar.reduce((t, s) => t + s.TUTAR, 0));
    const etiket = `fiş ${i} (%${oran}, ${satirSayisi} satır, işçilik ${tlToplam}, toplam ${fisToplam})`;
    const g = sarrafFaturaGirdisi({ baslik: { ...fisBaslik, KDV_ORANI: tlToplam > 0 ? oran : null }, satirlar }, "EFA2026000000002");
    const ozet = hesapla(g.satirlar);
    // Sıra: her altın satırı, işçiliği varsa hemen altında işçilik satırı (EF38)
    let k = 0;
    satirlar.forEach((s, j) => {
      const a = g.satirlar[k];
      // Gram / adet fişteki gibi, birimi doğru; altın bedeli fişteki gibi (KDV satır satır: kuruş kaymaz)
      assert.deepEqual([a.miktar, a.birimKodu, a.kdvOrani], s.URUN_TIPI === 3 ? [s.ADET, "C62", 0] : [s.MIKTAR, "GRM", 0], `${etiket}: ${j + 1}. altın`);
      assert.equal(ozet.satirlar[k].matrah, s._altin, `${etiket}: ${j + 1}. altın bedeli`);
      k++;
      if (s.ISCILIK_TUTARI > 0) {
        const x = g.satirlar[k];
        assert.equal(x.kdvOrani, oran, `${etiket}: ${j + 1}. işçilik oranı`);
        assert.equal(ozet.satirlar[k].matrah, s.ISCILIK_TUTARI, `${etiket}: ${j + 1}. işçilik fişteki TL`);
        assert.equal(ozet.satirlar[k].kdvTutari, r2((s.ISCILIK_TUTARI * oran) / 100), `${etiket}: ${j + 1}. işçilik KDV`);
        if (s.URUN_TIPI === 3) {
          // Ziynette gram yok: son çare 1 adet
          assert.deepEqual([x.miktar, x.birimKodu, x.birimFiyat], [1, "C62", s.ISCILIK_TUTARI], etiket);
        } else {
          // EF39: miktar altının gramı (fişteki gibi), fiyat işçilik ÷ gram, ad "22 ayar altın işçilik"
          assert.deepEqual([x.ad, x.miktar, x.birimKodu], ["22 ayar altın işçilik", s.MIKTAR, "GRM"], `${etiket}: ${j + 1}. işçilik`);
          assert.equal(r2(x.miktar * x.birimFiyat), s.ISCILIK_TUTARI, `${etiket}: ${x.miktar} × ${x.birimFiyat} ≠ ${s.ISCILIK_TUTARI}`);
          gramIscilik++;
        }
        k++;
      }
    });
    assert.equal(k, g.satirlar.length, etiket);
    assert.equal(ozet.odenecekTutar, fisToplam, etiket);
    if (i % 5 === 0) faturaSaglamasi(buildInvoiceXml({ ...g, gorunum: undefined, gonderici }).xml, fisToplam, etiket);
  }
  assert.ok(gramIscilik > 5000, `gramlı işçilik satırı sayısı ${gramIscilik}`);
});

test("Büyük rakamlar, eski fiş (İşçilik TL yok, fiş KDV'si var): 3.000 fiş → gram aynen, toplam kuruşu kuruşuna", () => {
  let tohumD = 99;
  const r = () => ((tohumD = (tohumD * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 3000; i++) {
    const satirSayisi = 1 + Math.floor(r() * 3);
    const satirlar = Array.from({ length: satirSayisi }, (_, j) => ({
      SATIR_NO: j + 1, URUN_ADI: "22 AYAR BİLEZİK", URUN_BIRIM: 1, MIKTAR: Math.round((0.5 + r() * 30000) * 100) / 100, ADET: 0,
      ISCILIK_HAS_GRAM: r2(r() * 3), TUTAR: 0, MILYEM: 0.916, PARA_HAS_ORANI: 0.916, URUN_TIPI: 1,
    }));
    // KDV satırlara işçilik has gramıyla dağılır (sarrafSatirKdvleri): has gram satırın büyüklüğüyle orantılı olsun
    satirlar.forEach((s) => {
      s.TUTAR = r2(s.MIKTAR * (2000 + r() * 8000) + r());
      s.ISCILIK_HAS_GRAM = Math.max(0.01, r2((s.TUTAR / 10000) * (0.8 + r() * 0.4)));
    });
    const fisToplam = r2(satirlar.reduce((t, s) => t + s.TUTAR, 0));
    const kdv = r2(0.01 + r() * fisToplam * 0.01); // işçilik = KDV ÷ %20 → altın payının altında kalır
    const etiket = `eski fiş ${i} (KDV ${kdv}, toplam ${fisToplam})`;
    const g = sarrafFaturaGirdisi({ baslik: { ...fisBaslik, KDV_ORANI: 20, KDV: kdv }, satirlar }, "EFA2026000000003");
    assert.deepEqual(g.satirlar.filter((s) => s.kdvOrani === 0).map((s) => [s.miktar, s.birimKodu]), satirlar.map((s) => [s.MIKTAR, "GRM"]), etiket);
    assert.equal(hesapla(g.satirlar).odenecekTutar, fisToplam, etiket);
    if (i % 5 === 0) faturaSaglamasi(buildInvoiceXml({ ...g, gorunum: undefined, gonderici }).xml, fisToplam, etiket);
  }
});

test("Uç değerler: 1 ton altın, 1 kuruşluk fiş, tam bölünen fiyat 2 hanede kalır, e-Banka girdisi değişmez", () => {
  // 1.000.000 gr (8 hanenin sınırı) hâlâ gram
  const ton = iscilikSizSatir({ ad: "24 ayar altın", miktar: 1_000_000, birimKodu: "GRM", birimFiyat: 0 }, 6_123_456_789.37);
  assert.deepEqual([ton.miktar, ton.birimKodu, ton.tutar], [1_000_000, "GRM", 6_123_456_789.37]);
  assert.equal(sagKurus(String(ton.miktar), ton.birimFiyat.toFixed(fiyatOndaligi(ton.birimFiyat))), 612345678937n);
  // 0,001 gr / 0,01 TL
  const kucuk = iscilikSizSatir({ ad: "22 ayar altın", miktar: 0.001, birimKodu: "GRM", birimFiyat: 0 }, 0.01);
  assert.deepEqual([kucuk.miktar, kucuk.birimKodu, kucuk.tutar], [0.001, "GRM", 0.01]);
  // Tam bölünen: 36 gr × 5.912,50 = 212.850 → 2 hane, XML'de ondalık eki yok
  const tam = kuyumUblSatirlari({ altinlar: [iscilikSizSatir({ ad: "22 ayar altın", miktar: 36, birimKodu: "GRM", birimFiyat: 0 }, 212850)], iscilik: null });
  assert.deepEqual([tam[0].birimFiyat, tam[0].birimFiyatOndalik], [5912.5, undefined]);
  // Ondalık birim fiyat çözücüsü: miktar / tutar sıfırsa null
  assert.deepEqual([birimFiyatCoz(0, 100), birimFiyatCoz(10, 0)], [null, null]);
  // e-Banka (girilen 2 haneli fiyat) altın satırı ondalık eki almaz: XML önceki gibi; işçilik altının gramıyla (EF39)
  const { girdi } = ebankaSatisGirdisi({ altinlar: [{ ad: "22 ayar altın", miktar: 3.9, birimKodu: "GRM", birimFiyat: 5706 }], iscilikKdvOrani: 20 }, 22669.32, { belgeNo: "KKA2026000000099", tarih: "2026-12-17", alici });
  assert.equal(girdi.satirlar[0].birimFiyatOndalik, undefined);
  assert.deepEqual([girdi.satirlar[1].ad, girdi.satirlar[1].miktar, girdi.satirlar[1].birimKodu], ["22 ayar altın işçilik", 3.9, "GRM"]);
  assert.equal(r2(3.9 * girdi.satirlar[1].birimFiyat), 346.6);
  assert.match(buildInvoiceXml({ ...girdi, gorunum: undefined, gonderici }).xml, /<cbc:PriceAmount currencyID="TRY">5706\.00<\/cbc:PriceAmount>/);
});

test("Ziynet grubu adetle, altın grubu gramla gider (17.12.2026): grup fiş satırının / ürün kartının tipinden, tip 0 ise kod ve addan", () => {
  // Grup kuralı
  assert.equal(kuyumSatirGrubu({ URUN_TIPI: 3 }), "ziynet");
  assert.equal(kuyumSatirGrubu({ URUN_TIPI: 1, URUN_ADI: "ÇEYREK ALTIN", URUN_KODU: "CEY" }), "altin", "kartta Altın tanımlı çeyrek altın grubundadır");
  assert.equal(kuyumSatirGrubu({ URUN_TIPI: 0, URUN_ADI: "ÇEYREK ALTIN", URUN_KODU: "CEY" }), "ziynet", "tip 0: addan ziynet");
  assert.equal(kuyumSatirGrubu({ URUN_TIPI: 0, URUN_ADI: "YARIM", URUN_KODU: "YRM" }), "ziynet");
  assert.equal(kuyumSatirGrubu({ URUN_TIPI: 0, URUN_ADI: "22 Ayar Altın", URUN_KODU: "22" }), "altin");
  assert.equal(kuyumSatirGrubu({ URUN_TIPI: 0, URUN_ADI: "ÇEYREK ALTIN", SATIR_URUN_TIPI: 1 }), "altin", "satırdaki tip (ekranın kaydettiği) önce");
  assert.equal(kuyumSatirGrubu({ URUN_TIPI: 1, URUN_ADI: "GREMSE", SATIR_URUN_TIPI: 3 }), "ziynet");
  assert.equal(kuyumSatirGrubu({ URUN_TIPI: 2, URUN_ADI: "GÜMÜŞ GRAM" }), "gumus");

  // Ekranın kaydettiği gibi: ziynette adet MIKTAR'a da yazılır; bilezikte ADET bilezik sayısı, MIKTAR gram
  const satir = (o: Record<string, unknown>) => ({ SATIR_NO: 1, URUN_BIRIM: 1, ISCILIK_HAS_GRAM: 0, MILYEM: 916, PARA_HAS_ORANI: 0.916, ...o });
  const satirlar = [
    satir({ SATIR_NO: 1, URUN_ADI: "22 AYAR BİLEZİK", URUN_KODU: "B22", URUN_TIPI: 1, SATIR_URUN_TIPI: 1, MIKTAR: 12.345, ADET: 2, TUTAR: 73_916.04 }),
    satir({ SATIR_NO: 2, URUN_ADI: "ÇEYREK ALTIN", URUN_KODU: "CEY", URUN_TIPI: 3, SATIR_URUN_TIPI: 3, URUN_BIRIM: 0, MIKTAR: 7, ADET: 7, TUTAR: 70_000.01 }),
    satir({ SATIR_NO: 3, URUN_ADI: "YARIM ALTIN", URUN_KODU: "YRM", URUN_TIPI: 0, SATIR_URUN_TIPI: 0, URUN_BIRIM: 0, MIKTAR: 3, ADET: 0, TUTAR: 60_000 }),
    satir({ SATIR_NO: 4, URUN_ADI: "ÇEYREK ALTIN", URUN_KODU: "CEY", URUN_TIPI: 1, SATIR_URUN_TIPI: 1, MIKTAR: 1.75, ADET: 0, TUTAR: 10_200.5 }),
    satir({ SATIR_NO: 5, URUN_ADI: "24 Ayar Altın", URUN_KODU: "24", URUN_TIPI: 0, SATIR_URUN_TIPI: 1, MIKTAR: 37.07, ADET: 0, TUTAR: 208_015, PARA_HAS_ORANI: 1, MILYEM: 1000 }),
  ];
  const toplam = r2(satirlar.reduce((t, s) => t + (s.TUTAR as number), 0));
  const g = sarrafFaturaGirdisi({ baslik: fisBaslik, satirlar } as any, "EFA2026000000003");
  assert.deepEqual(g.satirlar.map((s) => [s.miktar, s.birimKodu]), [[12.345, "GRM"], [7, "C62"], [3, "C62"], [1.75, "GRM"], [37.07, "GRM"]]);
  assert.deepEqual(g.satirlar.map((s) => s.ad), ["22 ayar altın", "ÇEYREK ALTIN", "YARIM ALTIN", "22 ayar altın", "24 ayar altın"]);
  assert.ok(!g.satirlar.some((s) => /\(\s*[\d.,]+\s*(gr|adet)\)/i.test(s.ad)), "adda gram / adet eki yok");
  faturaSaglamasi(buildInvoiceXml({ ...g, gonderici }).xml, toplam, "ziynet / altın");
  assert.equal(hesapla(g.satirlar).odenecekTutar, toplam);

  // Aynı fiş, işçilikli (İşçilik TL sütunu): birimler aynı kalır, işçilik ayrı satır
  const iscilikli = satirlar.map((s, i) => (i === 0 ? { ...s, ISCILIK_TUTARI: 1500, TUTAR: r2((s.TUTAR as number) + 1800) } : s));
  const g2 = sarrafFaturaGirdisi({ baslik: { ...fisBaslik, KDV_ORANI: 20 }, satirlar: iscilikli } as any, "EFA2026000000004");
  // İşçilik bileziğin altında, bileziğin gramıyla (12,345 Gram), fiyat 1.500 ÷ 12,345 (EF39)
  assert.deepEqual(g2.satirlar.map((s) => s.birimKodu), ["GRM", "GRM", "C62", "C62", "GRM", "GRM"]);
  assert.deepEqual(g2.satirlar.map((s) => s.miktar), [12.345, 12.345, 7, 3, 1.75, 37.07]);
  assert.deepEqual([g2.satirlar[1].ad, g2.satirlar[1].birimFiyat, g2.satirlar[1].kdvOrani], ["22 ayar altın işçilik", birimFiyatCoz(12.345, 1500), 20]);
  assert.equal(hesapla(g2.satirlar).satirlar[1].matrah, 1500);
  faturaSaglamasi(buildInvoiceXml({ ...g2, gonderici }).xml, r2(toplam + 1800), "ziynet / altın işçilikli");

  // A4 Sarraf fişi görünümü faturayla aynı birimi yazar (ekranın girdisinden: urunTipi satırın tipi)
  const a4 = sarrafFaturaGorunumu({ tip: 1, kdvOrani: null, istisnaKodu: null, satirlar: [
    { urunAdi: "22 AYAR BİLEZİK", urunKodu: "B22", urunTipi: 1, miktar: 12.345, adet: 2, tutar: 73_916.04, milyem: 916 },
    { urunAdi: "ÇEYREK ALTIN", urunKodu: "CEY", urunTipi: 3, miktar: 7, adet: 7, tutar: 70_000.01, milyem: 0 },
  ] } as any);
  const birimler = JSON.stringify(a4);
  assert.ok(/"birim":"Gram"/.test(birimler) && /"birim":"Adet"/.test(birimler), birimler.slice(0, 400));
  assert.ok(!/"miktarYazi":"7","birim":"Gram"/.test(birimler), "çeyrek gram yazılmamalı");
});

/* ---------------------------------------------------------------- Alış gider pusulası + e-İrsaliye (17.12.2026) */

const alisBaslik = { SARRAF_FISI_ID: 31, TIP: 0, BELGE_TURU: 0, TARIH: "2026-12-17T09:00:00Z", UNVAN: "AYŞE YILMAZ", VERGI_KIMLIK_NO: "10000000146",
  ADRES: "ÇAMLIK MAH. 7", IL_ADI: "DENİZLİ", ILCE_ADI: "PAMUKKALE", KDV_ORANI: 0, KDV: 0, SARRAF_FIS_NO: "SRF000777" };
const alisSatirlari = () => [
  { SATIR_NO: 1, URUN_ADI: "22 AYAR BİLEZİK", URUN_KODU: "B22", URUN_TIPI: 1, SATIR_URUN_TIPI: 1, URUN_BIRIM: 1, MIKTAR: 37.07, ADET: 2, TUTAR: 208_015, MILYEM: 0.916 },
  { SATIR_NO: 2, URUN_ADI: "ÇEYREK ALTIN", URUN_KODU: "CEY", URUN_TIPI: 3, SATIR_URUN_TIPI: 3, URUN_BIRIM: 0, MIKTAR: 7, ADET: 7, TUTAR: 70_000.01, MILYEM: 0 },
  { SATIR_NO: 3, URUN_ADI: "YARIM ALTIN", URUN_KODU: "YRM", URUN_TIPI: 0, SATIR_URUN_TIPI: 0, URUN_BIRIM: 0, MIKTAR: 3, ADET: 0, TUTAR: 60_000, MILYEM: 0 },
  { SATIR_NO: 4, URUN_ADI: "GÜMÜŞ HURDA", URUN_KODU: "GMS", URUN_TIPI: 2, SATIR_URUN_TIPI: 2, URUN_BIRIM: 1, MIKTAR: 1_234.567, ADET: 0, TUTAR: 98_765.43, MILYEM: 0.925 },
];

/** Gider pusulası XML sağlaması: her satırda miktar × fiyat = satır tutarı (tam ondalık), satırlar toplamı = ödenecek = fiş toplamı */
const giderSaglamasi = (xml: string, beklenenToplam: number, etiket: string) => {
  const satirlar = xmlSatirlari(xml);
  assert.ok(satirlar.length > 0, etiket);
  let toplam = 0n;
  for (const s of satirlar) {
    assert.ok((s.fiyat.split(".")[1] || "").length <= 8, `${etiket}: fiyat en çok 8 ondalık (${s.fiyat})`);
    assert.equal(sagKurus(s.miktar, s.fiyat), kurusYazi(s.tutar), `${etiket}: ${s.ad} ${s.miktar} ${s.birim} × ${s.fiyat} ≠ ${s.tutar}`);
    toplam += kurusYazi(s.tutar);
  }
  const beklenen = BigInt(Math.round(beklenenToplam * 100));
  assert.equal(toplam, beklenen, `${etiket}: satırlar ≠ fiş toplamı`);
  assert.equal(kurusYazi(/<cbc:PayableAmount[^>]*>([^<]+)</.exec(xml)![1]), beklenen, `${etiket}: ödenecek ≠ fiş toplamı`);
  return satirlar;
};

test("Alış gider pusulası (17.12.2026): ziynet adet, altın / gümüş gram; fiyat ondalıklı, ada gram / adet eki yok, toplam fişle aynı", () => {
  const g = sarrafGiderGirdisi({ baslik: alisBaslik, satirlar: alisSatirlari() } as any, "GDR2026000000001");
  assert.deepEqual(g.satirlar.map((s) => [s.miktar, s.birimKodu]), [[37.07, "GRM"], [7, "C62"], [3, "C62"], [1234.567, "GRM"]]);
  assert.deepEqual(g.satirlar.map((s) => s.ad), ["22 AYAR BİLEZİK (Milyem 916)", "ÇEYREK ALTIN", "YARIM ALTIN", "GÜMÜŞ HURDA (Milyem 925)"]);
  const { xml } = buildGiderPusulasiXml({ ...g, gonderici });
  const satirlar = giderSaglamasi(xml, 436_780.44, "alış");
  assert.deepEqual(satirlar.map((s) => `${s.miktar} ${s.birim} × ${s.fiyat} = ${s.tutar}`),
    ["37.07 GRM × 5611.4108 = 208015.00", "7 C62 × 10000.001 = 70000.01", "3 C62 × 20000.00 = 60000.00", "1234.567 GRM × 80.00006 = 98765.43"]);
  assert.equal(hesaplaGiderPusulasi(g.satirlar, "0003").odenecekTutar, 436_780.44);
  // Eskiden: bilezik "2 Adet (37,07 gr)", 7 çeyrek "1 Adet (7 adet, 7 gr)"
  assert.ok(!satirlar.some((s) => /\(\s*[\d.,]+\s*(gr|adet)/i.test(s.ad)));
});

test("Alış gider pusulası büyük rakamlar: 5.000 rastgele fiş (0,001 gr – 100 kg, 1 – 500 adet, 1 TL – 2 milyar TL) kuruşu kuruşuna", () => {
  for (let f = 0; f < 5000; f++) {
    const n = 1 + Math.floor(rastgele() * 4);
    const satirlar = Array.from({ length: n }, (_, j) => {
      const tur = Math.floor(rastgele() * 3); // 0 altın, 1 ziynet, 2 gümüş
      const buyuk = rastgele() < 0.3;
      const gram = Math.round((buyuk ? rastgele() * 100_000 : rastgele() * 500) * 1000) / 1000 || 0.001;
      const adet = 1 + Math.floor(rastgele() * 500);
      const tutar = Math.max(1, r2(buyuk ? rastgele() * 2_000_000_000 : rastgele() * 3_000_000));
      return tur === 1
        ? { SATIR_NO: j + 1, URUN_ADI: "ÇEYREK ALTIN", URUN_TIPI: 3, SATIR_URUN_TIPI: 3, URUN_BIRIM: 0, MIKTAR: adet, ADET: adet, TUTAR: tutar, MILYEM: 0 }
        : { SATIR_NO: j + 1, URUN_ADI: tur === 2 ? "GÜMÜŞ" : "22 AYAR BİLEZİK", URUN_TIPI: tur === 2 ? 2 : 1, SATIR_URUN_TIPI: tur === 2 ? 2 : 1, URUN_BIRIM: 1,
            MIKTAR: gram, ADET: Math.floor(rastgele() * 5), TUTAR: tutar, MILYEM: 0.916 };
    });
    const toplam = r2(satirlar.reduce((t, s) => t + s.TUTAR, 0));
    const etiket = `gider ${f}`;
    const g = sarrafGiderGirdisi({ baslik: alisBaslik, satirlar } as any, "GDR2026000000002");
    assert.deepEqual(g.satirlar.map((s) => [s.miktar, s.birimKodu]), satirlar.map((s) => (s.URUN_TIPI === 3 ? [s.ADET, "C62"] : [s.MIKTAR, "GRM"])), etiket);
    giderSaglamasi(buildGiderPusulasiXml({ ...g, gonderici }).xml, toplam, etiket);
  }
});

test("e-İrsaliye (17.12.2026): ziynet adet, altın / gümüş gram; ada gram eki yok; kuyum dışı satır eskisi gibi", () => {
  const satirlar = [...alisSatirlari(),
    { SATIR_NO: 5, URUN_ADI: "AMERİKAN DOLARI", URUN_KODU: "USD", URUN_TIPI: 0, SATIR_URUN_TIPI: 0, URUN_BIRIM: 0, MIKTAR: 100, ADET: 0, TUTAR: 4_250, MILYEM: 0 }];
  const b = sarrafIrsaliyeBilgisi({ baslik: { ...alisBaslik, TIP: 1 }, satirlar } as any);
  assert.deepEqual(b.satirlar.map((s) => [s.ad, s.miktar, s.birimKodu]), [
    ["22 AYAR BİLEZİK", 37.07, "GRM"], ["ÇEYREK ALTIN", 7, "C62"], ["YARIM ALTIN", 3, "C62"], ["GÜMÜŞ HURDA", 1234.567, "GRM"], ["AMERİKAN DOLARI", 100, "C62"]]);
});

test("A4 alış görünümü gider pusulasıyla aynı birim ve fiyatı yazar", () => {
  const a4 = sarrafFaturaGorunumu({ tip: 0, kdvOrani: null, istisnaKodu: null, satirlar: [
    { urunAdi: "22 AYAR BİLEZİK", urunKodu: "B22", urunTipi: 1, miktar: 37.07, adet: 2, tutar: 208_015, milyem: 916 },
    { urunAdi: "ÇEYREK ALTIN", urunKodu: "CEY", urunTipi: 3, miktar: 7, adet: 7, tutar: 70_000.01, milyem: 0 },
  ] } as any);
  assert.deepEqual(a4.faturaSatirlari.map((s) => [s.miktarYazi, s.birim, s.fiyatYazi, s.tutarYazi]),
    [["37,07", "Gram", "5.611,4108 TL", "208.015,00 TL"], ["7", "Adet", "10.000,001 TL", "70.000,01 TL"]]);
});

/* ---------------------------------------------------------------- İşçilik satırı (EF39, 17.12.2026 kullanıcı düzeltmesi) */

test("İşçilik satırı (EF39): miktar altının gramı (36 gr → 36 Gram), fiyat işçilik ÷ gram, ad '22 ayar altın işçilik'", () => {
  const isc = (gram: number, tl: number) => iscilikSatiri({ ad: "22 ayar altın", birimKodu: "GRM", miktar: gram }, tl, 0);
  assert.deepEqual(isc(36, 2500), { ad: "22 ayar altın işçilik", miktar: 36, birimKodu: "GRM", birimFiyat: 69.4444, tutar: 2500, altinIdx: 0 });
  assert.deepEqual([isc(1, 2000).miktar, isc(1, 2000).birimFiyat], [1, 2000]);
  assert.deepEqual([isc(12.345, 750).miktar, isc(12.345, 750).birimFiyat], [12.345, 60.753]);
  // Ziynet (adet) satırında işçilik olmaz; olursa son çare 1 adet
  assert.deepEqual(iscilikSatiri({ ad: "ÇEYREK ALTIN", birimKodu: "C62", miktar: 3 }, 100, 0).birimKodu, "C62");
  // Ad: ürünün tam adı + işçilik
  assert.equal(iscilikSatirAdi(["22 ayar altın"]), "22 ayar altın işçilik");
  assert.equal(iscilikSatirAdi(["22 AYAR ALTIN"]), "22 AYAR ALTIN İŞÇİLİK");
  assert.equal(iscilikSatirAdi(["24 ayar altın", "22 ayar altın", "24 ayar altın"]), "24 ayar altın, 22 ayar altın işçilik");
  assert.equal(iscilikSatirAdi([]), "işçilik");

  // Kullanıcının örneği fişte: 24 ayar 1 gr + işçilik 2.000 ; 22 ayar bilezik 36 gr + 2.500 ; 14 ayar kolye 12,345 gr + 750 (hepsi +%20)
  const satir = (o: Record<string, unknown>) => ({ SATIR_NO: 1, URUN_BIRIM: 1, ISCILIK_HAS_GRAM: 0, ADET: 0, ...o });
  const tutar = (gram: number, kur: number, tl: number) => r2(r2(gram * kur) + tl + r2(tl * 0.2));
  const satirlar = [
    satir({ SATIR_NO: 1, URUN_ADI: "24 AYAR GRAM", URUN_TIPI: 1, SATIR_URUN_TIPI: 1, MIKTAR: 1, ISCILIK_TUTARI: 2000, TUTAR: tutar(1, 6000, 2000), MILYEM: 0.995 }),
    satir({ SATIR_NO: 2, URUN_ADI: "22 AYAR BİLEZİK", URUN_TIPI: 1, SATIR_URUN_TIPI: 1, MIKTAR: 36, ADET: 2, ISCILIK_TUTARI: 2500, TUTAR: tutar(36, 5912.5, 2500), MILYEM: 0.916 }),
    satir({ SATIR_NO: 3, URUN_ADI: "14 AYAR KOLYE", URUN_TIPI: 1, SATIR_URUN_TIPI: 1, MIKTAR: 12.345, ISCILIK_TUTARI: 750, TUTAR: tutar(12.345, 3720.4, 750), MILYEM: 0.585 }),
  ];
  const toplam = r2(satirlar.reduce((t, s) => t + (s.TUTAR as number), 0));
  const g = sarrafFaturaGirdisi({ baslik: { ...fisBaslik, KDV_ORANI: 20 }, satirlar } as any, "EFA2026000000039");
  assert.deepEqual(g.satirlar.map((s) => [s.ad, s.miktar, s.birimKodu, s.birimFiyat, s.kdvOrani]), [
    ["24 ayar altın", 1, "GRM", 6000, 0],
    ["24 ayar altın işçilik", 1, "GRM", 2000, 20],
    ["22 ayar altın", 36, "GRM", 5912.5, 0],
    ["22 ayar altın işçilik", 36, "GRM", 69.4444, 20],
    ["14 ayar altın", 12.345, "GRM", 3720.4, 0],
    ["14 ayar altın işçilik", 12.345, "GRM", 60.753, 20],
  ]);
  const ozet = hesapla(g.satirlar);
  assert.deepEqual(ozet.satirlar.map((s) => s.matrah), [6000, 2000, 212850, 2500, r2(12.345 * 3720.4), 750]);
  assert.deepEqual([ozet.kdvToplam, ozet.odenecekTutar], [1050, toplam]);
  const { xml } = buildInvoiceXml({ ...g, gonderici });
  const x = faturaSaglamasi(xml, toplam, "EF39 üç ayar");
  assert.deepEqual(x.map((s) => [s.miktar, s.birim, s.fiyat]), [
    ["1", "GRM", "6000.00"], ["1", "GRM", "2000.00"], ["36", "GRM", "5912.50"], ["36", "GRM", "69.4444"],
    ["12.345", "GRM", "3720.40"], ["12.345", "GRM", "60.753"],
  ]);
  assert.ok(!/unitCode="C62"/.test(xml), "işçilik 1 Adet değil");

  // A4 Sarraf fişi aynı satırları yazar; Tutar KDV dahil (1.500 + %20 → 1.800), sütun toplamı ödenecek tutar
  const a4 = sarrafFaturaGorunumu({ tip: 1, kdvOrani: 20, istisnaKodu: null, satirlar: satirlar.map((s) => ({
    urunAdi: s.URUN_ADI, urunTipi: 1, miktar: s.MIKTAR, adet: s.ADET, tutar: s.TUTAR, milyem: (s.MILYEM as number) * 1000, iscilikTutari: s.ISCILIK_TUTARI,
  })) } as any) as any;
  const a4s = a4.faturaSatirlari as any[];
  assert.deepEqual(a4s.map((s) => [s.ad, s.miktarYazi, s.birim, s.fiyatYazi, s.tutarYazi]), [
    ["24 ayar altın", "1", "Gram", "6.000,00 TL", "6.000,00 TL"],
    ["24 ayar altın işçilik", "1", "Gram", "2.000,00 TL", "2.400,00 TL"],
    ["22 ayar altın", "36", "Gram", "5.912,50 TL", "212.850,00 TL"],
    ["22 ayar altın işçilik", "36", "Gram", "69,4444 TL", "3.000,00 TL"],
    ["14 ayar altın", "12,345", "Gram", "3.720,40 TL", "45.928,34 TL"],
    ["14 ayar altın işçilik", "12,345", "Gram", "60,753 TL", "900,00 TL"],
  ]);
  assert.equal(r2(a4s.reduce((t, s) => t + s.tutar, 0)), toplam, "A4 Tutar sütunu toplamı = ödenecek");
});

test("İşçilik satırı büyük rakamlar: 100.000 rastgele (gram 0,001 – 100.000, işçilik 0,01 TL – 10 milyon TL) → hep altının gramı, fiyat ≤ 8 hane, kuruşu kuruşuna", () => {
  let tohumI = 3812;
  const r = () => ((tohumI = (tohumI * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 100_000; i++) {
    const iscilik = r2(0.01 + r() * [100, 5000, 250_000, 10_000_000][i % 4]);
    const hane = i % 4;
    const gram = Math.max(0.001, Math.round(r() * [10, 1000, 100_000][i % 3] * 10 ** hane) / 10 ** hane);
    const x = iscilikSatiri({ ad: "22 ayar altın", birimKodu: "GRM", miktar: gram }, iscilik, 0);
    const etiket = `${iscilik} TL / ${gram} gr`;
    assert.equal(x.birimKodu, "GRM", `${etiket}: gram satırı olmalı`);
    assert.equal(x.miktar, gram, `${etiket}: miktar altının gramı`);
    const fh = fiyatOndaligi(x.birimFiyat);
    assert.ok(fh <= 8 && Number(x.birimFiyat.toFixed(fh)) === x.birimFiyat, `${etiket}: fiyat ${x.birimFiyat} 8 haneden uzun`);
    // Bağımsız sağlama: belgeye yazılacak yazıların tam çarpımı
    const gYazi = gram.toFixed(8).replace(/0+$/, "").replace(/\.$/, "");
    assert.equal(sagKurus(gYazi, x.birimFiyat.toFixed(fh)), BigInt(Math.round(iscilik * 100)), `${etiket}: ${gYazi} × ${x.birimFiyat}`);
    assert.equal(r2(gram * x.birimFiyat), iscilik, `${etiket}: kayan nokta`);
  }
});

test("Gider pusulası şablonu: GİB dosyası değişmeden, uyarlamada miktar hücresi 8 haneye kadar (8 haneli miktar kesilmez)", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const kopya = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../belge/xslt/giderPusulasi.xslt"), "utf8");
  assert.ok(kopya.includes("format-number(./cbc:CreditedQuantity, '###.###,####', 'european')"), "GİB kopyası olduğu gibi kalmalı");
  const uyarlanmis = xsltFaturaKokuneUyarla(kopya);
  assert.ok(uyarlanmis.includes("format-number(./cbc:InvoicedQuantity, '###.###,########', 'european')"), "uyarlamada miktar 8 hane");
  assert.ok(!uyarlanmis.includes("'###.###,####', 'european'"), "4 haneli miktar biçimi kalmamalı");
  // Belgedeki şablon eki de uyarlanmış hal; işçilik gramı XML'de 8 haneye kadar yazılır
  const { xml } = buildGiderPusulasiXml({
    belgeNo: "LKG2026000000099", tarih: "2026-12-17", belgeTipi: "SATIS", paraBirimi: "TRY", vergiTuruKodu: "0003",
    gonderici: { vknTckn: "1234567890", unvan: "LİKYA KUYUM A.Ş.", adres: "A", il: "ANTALYA", ilce: "MURATPAŞA", vergiDairesi: "ANTALYA" } as any,
    alici: { vknTckn: "10000000146", unvan: "AYŞE YILMAZ", ad: "AYŞE", soyad: "YILMAZ", adres: "B", il: "ANTALYA", ilce: "KONYAALTI" } as any,
    satirlar: [{ ad: "22 AYAR ALTIN", miktar: 36, birimKodu: "GRM", birimFiyat: 5415.85, vergiOrani: 0 },
      { ad: "22 AYAR İŞÇİLİK", miktar: 0.333333, birimKodu: "GRM", birimFiyat: 6000, vergiOrani: 0 }],
  } as any);
  assert.match(xml, /<cbc:InvoicedQuantity unitCode="GRM">0\.333333<\/cbc:InvoicedQuantity>/);
  const ek = /filename="[^"]*\.xslt"[^>]*>([^<]+)</.exec(xml)![1];
  assert.ok(Buffer.from(ek.replace(/\s/g, ""), "base64").toString("utf8").includes("'###.###,########', 'european'"), "belgedeki şablon eki 8 haneli miktarla");
});

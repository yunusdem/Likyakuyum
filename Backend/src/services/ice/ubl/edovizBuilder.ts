import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escapeXml } from "../ice.client.js";
import { ApiError } from "../../../utils/ApiError.js";
import { tutarYaziyla } from "../../ebelgeKaynakPdf.js";
import type { EDovizGirdi, EDovizOdemeYontemi } from "../ice.edoviz.js";
import { gorselVarMi, xsltGorselEkle, type EbelgeGorselleri } from "../../belge/ebelgeGorselXslt.js";

/**
 * e-Döviz ve Kıymetli Maden Alım Satım Belgesi UBL (CreditNote) üreticisi — GİB paket v1.3 (docs/ice/gib-edoviz-v13 örnekleri,
 * docs/EDOVIZ_SURUM2_YOL_HARITASI.md K11).
 *
 * Neden: ICE'nin `send_edoviz_basic` 2.0 gövdesi şahıs (11 haneli TCKN) müessesede belgeye kişi bilgisini (Person) yazmıyor ve GİB
 * şematronu "AccountingSupplierParty/Party altında TCKN varsa Person alanı zorunludur" diye reddediyor (ICE TEST 23.11.2026; Adi/Soyadi
 * dolu, unvan dolu ve boş denendi). `send_edoviz` belgeyi bizim ürettiğimiz XML olarak alır; burada Person GİB kılavuzundaki gibi yazılır.
 *
 * Alan düzeni GİB'in "Döviz Alım/Satım Belgesi.xml" örnekleriyle birebir aynıdır. Tutarlar ve hesap kuru ICE TEST'te doğrulanan
 * kurallarla (ice.edoviz.ts surum2Tutarlari, tutar.hesapKuru) çağıran tarafından verilir.
 */

const XSLT_KLASORU = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../belge/xslt");
const xsltOnbellek = new Map<string, string>();

/**
 * GİB paketindeki alim.xslt / satim.xslt'nin kopyaları (Backend/belge/xslt), Base64. Değişiklik yalnız kıymetli maden satırları:
 * miktar CreditNoteLine/CreditedQuantity'den küsuratıyla ve birimiyle ("2,5 gr (24 Ayar Gram Altın)"), birim fiyat
 * CreditNoteLine/Price'tan TL (satır yoksa GİB'in eski hesabı); "(ADET)" etiketten kalktı; ICE'de boşluk kaybı ve tek ad için küçük değişiklikler dosyanın başındaki notta.
 * Döviz belgesinin görünümü aynen GİB'in.
 */
export const edovizXsltBase64 = (alim: boolean): string => {
  const ad = alim ? "edovizAlim.xslt" : "edovizSatim.xslt";
  const hazir = xsltOnbellek.get(ad);
  if (hazir) return hazir;
  let icerik: Buffer;
  try {
    icerik = fs.readFileSync(path.join(XSLT_KLASORU, ad));
  } catch {
    icerik = Buffer.alloc(0);
  }
  if (!icerik.length) {
    throw ApiError.internal(`e-Döviz görünüm şablonu (Backend/belge/xslt/${ad}) sunucuda bulunamadı; belge gönderilmedi.`);
  }
  const b64 = icerik.toString("base64");
  xsltOnbellek.set(ad, b64);
  return b64;
};

/** Şablon + firmanın logo / imza / kaşesi (docs/EBELGE_LOGO_KASE_YOL_HARITASI.md); görsel yoksa şablon aynen */
export const edovizXsltGorselli = (alim: boolean, gorseller?: EbelgeGorselleri): string =>
  gorselVarMi(gorseller)
    ? Buffer.from(xsltGorselEkle(Buffer.from(edovizXsltBase64(alim), "base64").toString("utf8"), "EDOVIZ", gorseller), "utf8").toString("base64")
    : edovizXsltBase64(alim);

const e = escapeXml;
const dolu = (v: unknown): boolean => v !== undefined && v !== null && String(v).trim() !== "";
const tutar = (n: number): string => (Math.round(Number(n) * 100) / 100).toFixed(2);
const kur6 = (n: number): string => Number(n).toFixed(6).replace(/\.?0+$/, "");
/** Hesap kurunun ondalık sayısı: GİB paket v1.4 kural 25 (CalculationRate en çok 10 ondalık; v1.3'te 6). */
export const HESAP_KURU_ONDALIK = 10;
/** Hesap kuru metni (PaymentExchangeRate, maden PricingExchangeRate): 6 ondalıkta 1.280 USD belgede 1.280,02 çıkıyordu. */
const kur10 = (n: number): string => Number(n).toFixed(HESAP_KURU_ONDALIK).replace(/\.?0+$/, "");
const etiket = (ad: string, v: unknown): string => (dolu(v) ? `<${ad}>${e(String(v).trim())}</${ad}>` : "");

/** Türkiye saatine göre tarih (yyyy-MM-dd) ve saat (HH:mm:ss) — GİB IssueDate / IssueTime. */
export const trTarihSaat = (iso: string): { tarih: string; saat: string } => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw ApiError.badRequest("e-Döviz belge tarihi geçersiz.");
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Istanbul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  return { tarih: `${p.year}-${p.month}-${p.day}`, saat: `${p.hour === "24" ? "00" : p.hour}:${p.minute}:${p.second}` };
};

/** GİB PaymentMeansCode: Nakit 10, Banka Kartı 55, Havale 46, Ödeme Sistemleri 68 (kılavuz §3.16). */
const ODEME_KODU: Record<EDovizOdemeYontemi, string> = { NAKIT: "10", EFTHAVALE: "46", KREDIKARTIBANKAKARTI: "55", ODEMESISTEMLERI: "68" };
/** GİB örneğindeki sabit hesap değerleri: nakitte "0", diğerlerinde boş IBAN. */
const hesapNo = (y: EDovizOdemeYontemi): string => (y === "NAKIT" ? "0" : "TR000000000000000000000000");

const kimlikSemasi = (no: string): "TCKN" | "VKN" | null => (/^\d{11}$/.test(no) ? "TCKN" : /^\d{10}$/.test(no) ? "VKN" : null);

const adresXml = (sokak?: string, ilce?: string, il?: string, ulke?: string, ulkeKodu?: string): string =>
  `<cac:PostalAddress>` +
  etiket("cbc:StreetName", sokak) +
  etiket("cbc:CitySubdivisionName", ilce) +
  etiket("cbc:CityName", il) +
  `<cac:Country>${etiket("cbc:IdentificationCode", ulkeKodu)}<cbc:Name>${e(dolu(ulke) ? String(ulke).trim() : "Türkiye")}</cbc:Name></cac:Country>` +
  `</cac:PostalAddress>`;

/** Ülke adından GİB ülke kodu: yalnız Türkiye bilinir (boş ülke de Türkiye yazılır); başka ülkede kod yazılmaz (alan seçimli). */
const ulkeKoduBul = (ulke?: string): string => {
  const u = String(ulke ?? "").trim().toLocaleUpperCase("tr-TR").replace(/İ/g, "I").replace(/Ü/g, "U");
  return u === "" || u === "TURKIYE" || u === "TURKEY" || u === "TR" ? "TR" : "";
};

/** Kıymetli maden (altın) belgesi mi: GİB senaryosu EKIYMETLIMADENBELGE (ice.edoviz.ts kiymetliMadenBelgesiMi ile aynı). */
const madenMi = (g: Pick<EDovizGirdi, "profileId">): boolean => String(g.profileId || "").trim().toUpperCase() === "EKIYMETLIMADENBELGE";

/**
 * Belgenin altındaki not kutusuna giden standart notlar (Sebat'ın GİB'e gitmiş isimli/isimsiz alım-satım belgeleri gibi):
 * tutarın yazıyla hali (ALIM'da vergi dahil TL, SATIM'da ödenecek TL), "K.M.V. kura dahildir" (örneklerde alımda da var; KMV'li
 * satışta yalnız kura dahil fişte — kurdan hariçte KMV tutarın üstüne eklendiği için yazılmaz, ICE TEST 18.12.2026 B2),
 * SATIM'da satışın dayanağı (32 Sayılı Karar), müşterinin ülke kodu ve uyruğu, vezne, döviz adı. Saf fonksiyon.
 */
export const standartNotlar = (g: EDovizGirdi, s: Pick<EDovizUblSecenek, "alim" | "tutarlar">): string[] => {
  const n: string[] = [];
  const tl = s.alim ? Number(s.tutarlar.vergiDahil) : Number(g.tutar.payableAmount);
  if (tl > 0) n.push(`Yazıyla: #${tutarYaziyla(tl)}#`);
  if (s.alim || !(Number(g.tutar.vergiTutari) > 0) || g.tutar.kmvKuraDahil) n.push("K.M.V. kura dahildir.");
  const ulkeKodu = ulkeKoduBul(g.musteri.ulke);
  if (ulkeKodu) n.push(`Ülke kodu: ${ulkeKodu}`);
  if (dolu(g.musteri.uyruk)) n.push(`Uyruk: ${String(g.musteri.uyruk).trim()}`);
  if (!s.alim) n.push("Satışın dayanağı: 32 Sayılı Karar");
  if (dolu(g.vezne)) n.push(`Vezne: ${String(g.vezne).trim()}`);
  if (dolu(g.paraAdi)) n.push(`Açıklama: ${String(g.paraAdi).trim()}`);
  // Kıymetli maden: GİB XSLT miktarı küsuratsız basıyor (Currency_Type '###.##0': 2,5 gr → "3"); satımda belgedeki miktar ve
  // XSLT'nin "Birim Fiyatı" (1 ÷ kur) 6 ondalıklı TL → maden kurundan gelip sapıyor (71 gr / 450.500 TL: 71,18 ve 6.329,11; gerçek
  // 6.345,07). Fişteki gerçek miktar (satımda birim fiyatla) notta yazılır.
  if (madenMi(g) && Number(g.tutar.miktar) > 0) {
    const miktar = Number(g.tutar.miktar).toLocaleString("tr-TR", { maximumFractionDigits: 3 });
    const birimFiyat = Number(g.tutar.tlKarsilikKuru);
    n.push(
      `Kıymetli maden miktarı: ${miktar} ${dolu(g.paraAdi) ? String(g.paraAdi).trim() : g.tutar.kod}` +
        (!s.alim && birimFiyat > 0
          ? `, birim fiyatı: ${birimFiyat.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`
          : "")
    );
  }
  return n;
};

/** Kıymetli maden birimi: gram altın ve külçe gram (UN/ECE GRM), sikke altın (çeyrek, yarım, tam, iki buçukluk, beşlik) adet (C62). */
export const madenBirimKodu = (kod: string): "GRM" | "C62" => (/^XAU_22/i.test(String(kod || "").trim()) ? "C62" : "GRM");

/**
 * Belge satırı. Döviz belgesinde GİB örneğindeki gibi yalnız ID (şemadan geçmek için tek boş satır). Kıymetli madende fişteki
 * gerçek miktar (CreditedQuantity, birimiyle) ve TL birim fiyat (Price): toplamlardaki maden tutarı GİB kuralı yüzünden kurdan
 * türetilir (satımda 6 ondalıklı TL → maden kuru: 71 gr / 450.500 TL belgede 71,18 gr, birim fiyat 1 ÷ kur 6.329,11) ve GİB
 * XSLT'si miktarı küsuratsız, ad bitişik basıyordu (2 gr satış "2 24 Ayar Gram Altın" → "224", DSS2026000007641). Belgenin
 * görünüm şablonu (Backend/belge/xslt) miktarı ve birim fiyatı bu satırdan okur. GİB şematronunda satır kuralı yok.
 */
const satirXml = (g: EDovizGirdi): string => {
  const miktar = Number(g.tutar.miktar), fiyat = Number(g.tutar.tlKarsilikKuru);
  if (!madenMi(g) || !(miktar > 0)) return `<cac:CreditNoteLine><cbc:ID>1</cbc:ID></cac:CreditNoteLine>`;
  return (
    `<cac:CreditNoteLine><cbc:ID>1</cbc:ID>` +
    `<cbc:CreditedQuantity unitCode="${madenBirimKodu(g.tutar.kod)}">${Number(miktar.toFixed(3))}</cbc:CreditedQuantity>` +
    (fiyat > 0 ? `<cac:Price><cbc:PriceAmount currencyID="TRY">${tutar(fiyat)}</cbc:PriceAmount></cac:Price>` : "") +
    `</cac:CreditNoteLine>`
  );
};

const iletisimXml = (telefon?: string, eposta?: string): string =>
  dolu(telefon) || dolu(eposta) ? `<cac:Contact>${etiket("cbc:Telephone", telefon)}${etiket("cbc:ElectronicMail", eposta)}</cac:Contact>` : "";

const kisiXml = (ad?: string, soyad?: string, uyruk?: string): string =>
  `<cac:Person>${etiket("cbc:FirstName", ad)}${etiket("cbc:FamilyName", soyad)}${etiket("cbc:NationalityID", uyruk)}</cac:Person>`;

const ekBelgeXml = (id: string, tarih: string, tur: string, ek = ""): string =>
  `<cac:AdditionalDocumentReference><cbc:ID>${e(id)}</cbc:ID><cbc:IssueDate>${e(tarih)}</cbc:IssueDate>` +
  `<cbc:DocumentTypeCode>${e(tur)}</cbc:DocumentTypeCode>${ek}</cac:AdditionalDocumentReference>`;

export interface EDovizUblSecenek {
  /** ALIM mı (DOVIZALIMBELGESI / ALIM) */
  alim: boolean;
  /** surum2Tutarlari(g): belgeye yazılacak karşılık / vergi hariç / vergi dahil tutarlar */
  tutarlar: { karsilik: number; vergiHaric: number; vergiDahil: number };
  /** Test için: XSLT eki yerine verilen Base64 (verilmezse Backend/belge/xslt'den okunur) */
  xsltBase64?: string;
}

/** EDovizGirdi → GİB v1.3 CreditNote XML (UTF-8 metin). */
export const edovizUblXml = (g: EDovizGirdi, s: EDovizUblSecenek): string => {
  const { tarih } = trTarihSaat(g.duzenlemeTarihi);
  const { saat } = trTarihSaat(g.duzenlemeSaati);
  const belgeNo = g.belgeNo.trim().toUpperCase();
  const doviz = g.tutar.kod;
  const kur = Number(g.tutar.hesapKuru);
  const ym = g.yetkiliMuessese;
  const ymNo = String(ym.vknTckn || "").trim();
  const ymSema = kimlikSemasi(ymNo);
  if (!ymSema) throw ApiError.badRequest("Müessese VKN/TCKN 10 ya da 11 hane olmalı; e-Döviz belgesi kurulamadı.");
  const m = g.musteri;
  const mNo = String(m.vknTckn || "").trim();
  const mSema = kimlikSemasi(mNo);

  // Standart notlar + fişin e-Belge notu. GİB XSLT'si notları belgenin altındaki kutuda basar; boş kalmasın diye GİB'e gitmiş
  // örnek belgelerdeki (Sebat, 11-12.11.2026) notlar yazılır.
  // dovizGirdisi altın fişinde döviz adını (ALTIN GR) 1.0 için ayrıca not olarak da koyuyor; standart notta "Açıklama:" ile var.
  const paraAdi = String(g.paraAdi ?? "").trim();
  const notListesi = [...standartNotlar(g, s), ...(g.notlar || []).filter((n) => dolu(n) && String(n).trim() !== paraAdi)];
  const notlar = [...new Set(notListesi)].map((n) => `<cbc:Note>${e(String(n).trim())}</cbc:Note>`).join("");

  // İlave dokümanlar: XSLT görünümü, istatistik no; alımda geldiği ülke / geliş nedeni ve (varsa) gümrük bilgileri
  const xslt =
    `<cac:AdditionalDocumentReference><cbc:ID>${e(g.uuid)}</cbc:ID><cbc:IssueDate>${e(tarih)}</cbc:IssueDate>` +
    `<cbc:DocumentType>XSLT</cbc:DocumentType><cac:Attachment>` +
    `<cbc:EmbeddedDocumentBinaryObject mimeCode="application/xml" encodingCode="Base64" characterSetCode="UTF-8" filename="${e(belgeNo)}.xslt">` +
    (s.xsltBase64 ?? edovizXsltGorselli(s.alim, g.gorseller)) +
    `</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>`;
  const istatistik = dolu(g.istatistikNo) ? ekBelgeXml(String(g.istatistikNo).trim(), tarih, "ISTATISTIKNO") : "";
  const eb = g.ekBilgiler;
  const alimEkleri = s.alim
    ? (dolu(eb?.geldigiUlke)
        ? ekBelgeXml("", tarih, "GELDIGIULKE", `<cac:IssuerParty><cac:PartyIdentification><cbc:ID/></cac:PartyIdentification>` +
            `<cac:PostalAddress><cac:Country><cbc:Name>${e(String(eb!.geldigiUlke).trim())}</cbc:Name></cac:Country></cac:PostalAddress></cac:IssuerParty>`)
        : "") +
      (dolu(eb?.gelisNedeni) ? ekBelgeXml(String(eb!.gelisNedeni).trim(), tarih, "GELISNEDENI") : "") +
      (eb?.ihracatYabanciSermaye
        ? ekBelgeXml("", trTarihSaat(eb.gumrukBeyanTarihi).tarih, "GBTARIHI") +
          ekBelgeXml(eb.gumrukBeyanNo || "", trTarihSaat(eb.gumrukBeyanTarihi).tarih, "GBNO") +
          ekBelgeXml("", trTarihSaat(eb.dbtTarihi).tarih, "DBTTARIH") +
          ekBelgeXml(eb.dbtSayi || "", trTarihSaat(eb.dbtTarihi).tarih, "DBTSAYI") +
          ekBelgeXml("", trTarihSaat(eb.gmtyTarihi).tarih, "GMTYTARIH") +
          ekBelgeXml(eb.gmtySayi || "", trTarihSaat(eb.gmtyTarihi).tarih, "GMTYSAYI")
        : "")
    : "";

  const imza =
    `<cac:Signature><cbc:ID schemeID="VKN_TCKN">${e(ymNo)}</cbc:ID><cac:SignatoryParty>` +
    `<cac:PartyIdentification><cbc:ID schemeID="${ymSema}">${e(ymNo)}</cbc:ID></cac:PartyIdentification>` +
    (dolu(ym.unvan) ? `<cac:PartyName><cbc:Name>${e(String(ym.unvan).trim())}</cbc:Name></cac:PartyName>` : "") +
    adresXml(ym.adres, ym.ilce, ym.sehir, ym.ulke) +
    `</cac:SignatoryParty><cac:DigitalSignatureAttachment><cac:ExternalReference>` +
    `<cbc:URI>#Signature_${e(belgeNo)}</cbc:URI></cac:ExternalReference></cac:DigitalSignatureAttachment></cac:Signature>`;

  const duzenleyen =
    `<cac:AccountingSupplierParty><cac:Party>` +
    `<cac:PartyIdentification><cbc:ID schemeID="${ymSema}">${e(ymNo)}</cbc:ID></cac:PartyIdentification>` +
    `<cac:PartyIdentification><cbc:ID schemeID="SUBENO">${e(String(g.odeme.yetkiliMuesseseDosyaNo || "").trim())}</cbc:ID></cac:PartyIdentification>` +
    (dolu(ym.unvan) ? `<cac:PartyName><cbc:Name>${e(String(ym.unvan).trim())}</cbc:Name></cac:PartyName>` : "") +
    adresXml(ym.adres, ym.ilce, ym.sehir, ym.ulke, "TR") +
    (dolu(ym.vergiDairesi) ? `<cac:PartyTaxScheme><cac:TaxScheme><cbc:Name>${e(String(ym.vergiDairesi).trim())}</cbc:Name></cac:TaxScheme></cac:PartyTaxScheme>` : "") +
    iletisimXml(ym.telefon, ym.eposta) +
    // Şahıs müessese: GİB "TCKN varsa Person zorunlu" (ad, soyad, uyruk). Uyruk alanı firma tanımında yok; müessese sahibi TR.
    (ymSema === "TCKN" ? kisiXml(ym.ad, ym.soyad, "TR") : "") +
    `</cac:Party></cac:AccountingSupplierParty>`;

  const musteri =
    `<cac:AccountingCustomerParty><cac:Party>` +
    (mSema
      ? `<cac:PartyIdentification><cbc:ID schemeID="${mSema}">${e(mNo)}</cbc:ID></cac:PartyIdentification>`
      : dolu(m.pasaportNo)
        ? `<cac:PartyIdentification><cbc:ID schemeID="PASAPORTNO">${e(String(m.pasaportNo).trim())}</cbc:ID></cac:PartyIdentification>`
        : "") +
    `<cac:PartyIdentification><cbc:ID schemeID="MUSTERITURU">${e(String(m.musteriTuru || "GERCEKKISI").trim())}</cbc:ID></cac:PartyIdentification>` +
    (dolu(m.unvan) ? `<cac:PartyName><cbc:Name>${e(String(m.unvan).trim())}</cbc:Name></cac:PartyName>` : "") +
    // Ülke kodu ve vergi dairesi GİB'e gitmiş örnek belgelerdeki gibi (Sebat SBT2026000161696: TCKN'li şahıs firmasında da vergi dairesi)
    adresXml(m.adres, m.ilce, m.sehir, m.ulke, ulkeKoduBul(m.ulke)) +
    (dolu(m.vergiDairesi)
      ? `<cac:PartyTaxScheme><cac:TaxScheme><cbc:Name>${e(String(m.vergiDairesi).trim())}</cbc:Name></cac:TaxScheme></cac:PartyTaxScheme>`
      : "") +
    iletisimXml(m.telefon, m.eposta) +
    (mSema !== "VKN" ? kisiXml(m.ad, m.soyad, m.uyruk) : "") +
    `</cac:Party></cac:AccountingCustomerParty>`;

  // Müşteri = ödeyen (Payer), döviz bürosu = ödenen (Payee) — GİB'in iki örneğinde de böyle
  const my = g.odeme.musteriYontemi || "NAKIT";
  const by = g.odeme.buroYontemi || "NAKIT";
  // GİB'in alım/satım XSLT'si "Dosya No-Şube Kodu"nu PayeeFinancialAccount/FinancialInstitutionBranch/FinancialInstitution/Name'den
  // basıyor (v1.3 paketinde XSLT güncellenmemiş, dosya no SUBENO'ya taşınmış). Yazılmazsa basılı belgede satır boş kalır;
  // Sebat'ın GİB'e gitmiş belgelerinde de bu alan dolu. Seçimli UBL alanı, GİB şematronu itiraz etmiyor.
  const dosyaNo = String(g.odeme.yetkiliMuesseseDosyaNo || "").trim();
  const subeXml = dosyaNo
    ? `<cac:FinancialInstitutionBranch><cac:FinancialInstitution><cbc:Name>${e(dosyaNo)}</cbc:Name></cac:FinancialInstitution></cac:FinancialInstitutionBranch>`
    : "";
  const odeme =
    `<cac:PaymentMeans><cbc:PaymentMeansCode listID="UN/4461">${ODEME_KODU[my]}</cbc:PaymentMeansCode>` +
    `<cac:PayerFinancialAccount><cbc:ID>${hesapNo(my)}</cbc:ID></cac:PayerFinancialAccount></cac:PaymentMeans>` +
    `<cac:PaymentMeans><cbc:PaymentMeansCode listID="UN/4461">${ODEME_KODU[by]}</cbc:PaymentMeansCode>` +
    `<cac:PayeeFinancialAccount><cbc:ID>${hesapNo(by)}</cbc:ID>${subeXml}</cac:PayeeFinancialAccount></cac:PaymentMeans>`;

  // USD karşılığı (K12): ICE send_edoviz bu eleman yokken belgeyi kaydedemiyor ("SP_Save_3rd_edoviz_detay ... kaydedilemedi",
  // ICE TEST 23.11.2026 V2; eklenince V1/V4 kabul). Kur yoksa ön kontrol belgeyi ICE'ye göndermez. USD belgede USD → USD 1.
  const usd = Number(g.tutar.usdKuru);
  // Yönlü hesap kuru: ALIM döviz/maden → TRY, SATIM TRY → döviz/maden
  const kaynak = s.alim ? doviz : "TRY";
  const hedef = s.alim ? "TRY" : doviz;
  // Kıymetli maden (Teknik Kılavuz 1.3 §3.17): PricingExchangeRate'e USD karşılığı değil "külçe altın karşılığı (Birim Fiyat)"
  // yazılır; GİB satım XSLT'si birim fiyatı 1 ÷ bu kur diye basıyor. Gram altında birim fiyat = hesap kuru, aynı yönde.
  const fiyatKuru = madenMi(g)
    ? `<cac:PricingExchangeRate><cbc:SourceCurrencyCode>${e(kaynak)}</cbc:SourceCurrencyCode><cbc:TargetCurrencyCode>${e(hedef)}</cbc:TargetCurrencyCode>` +
      `<cbc:CalculationRate>${kur10(kur)}</cbc:CalculationRate></cac:PricingExchangeRate>`
    : usd > 0
      ? `<cac:PricingExchangeRate><cbc:SourceCurrencyCode>${e(doviz)}</cbc:SourceCurrencyCode><cbc:TargetCurrencyCode>USD</cbc:TargetCurrencyCode>` +
        `<cbc:CalculationRate>${kur6(usd)}</cbc:CalculationRate></cac:PricingExchangeRate>`
      : "";
  const odemeKuru =
    `<cac:PaymentExchangeRate><cbc:SourceCurrencyCode>${e(kaynak)}</cbc:SourceCurrencyCode>` +
    `<cbc:TargetCurrencyCode>${e(hedef)}</cbc:TargetCurrencyCode><cbc:CalculationRate>${kur10(kur)}</cbc:CalculationRate></cac:PaymentExchangeRate>`;

  const vergi =
    `<cac:TaxTotal><cbc:TaxAmount currencyID="TRY">${tutar(g.tutar.vergiTutari)}</cbc:TaxAmount><cac:TaxSubtotal>` +
    `<cbc:TaxableAmount currencyID="TRY">${tutar(g.tutar.vergiMatrahi)}</cbc:TaxableAmount>` +
    `<cbc:TaxAmount currencyID="TRY">${tutar(g.tutar.vergiTutari)}</cbc:TaxAmount>` +
    `<cbc:CalculationSequenceNumeric>1</cbc:CalculationSequenceNumeric><cbc:Percent>${Number(g.tutar.vergiOrani) || 0}</cbc:Percent>` +
    `<cac:TaxCategory><cac:TaxScheme><cbc:Name>${e(g.tutar.vergiAdi || "BSMV")}</cbc:Name>` +
    `<cbc:TaxTypeCode>${e(g.tutar.vergiKodu || "0021")}</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>`;

  // ALIM: karşılık TL, ödenecek döviz; SATIM: karşılık döviz, ödenecek TL (GİB örnekleri)
  const t = s.tutarlar;
  const toplamlar =
    `<cac:LegalMonetaryTotal>` +
    `<cbc:LineExtensionAmount currencyID="${e(s.alim ? "TRY" : doviz)}">${tutar(t.karsilik)}</cbc:LineExtensionAmount>` +
    `<cbc:TaxExclusiveAmount currencyID="TRY">${tutar(t.vergiHaric)}</cbc:TaxExclusiveAmount>` +
    `<cbc:TaxInclusiveAmount currencyID="TRY">${tutar(t.vergiDahil)}</cbc:TaxInclusiveAmount>` +
    `<cbc:PayableAmount currencyID="${e(s.alim ? doviz : "TRY")}">${tutar(g.tutar.payableAmount)}</cbc:PayableAmount>` +
    `</cac:LegalMonetaryTotal>`;

  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<CreditNote xmlns="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"` +
    ` xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"` +
    ` xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"` +
    ` xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">` +
    // ICE imza için UBLExtensions'ı doldurur (gider pusulasında "prefix ext is not bound" görüldü; ilk çocuk olmalı)
    `<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent/></ext:UBLExtension></ext:UBLExtensions>` +
    `<cbc:UBLVersionID>2.1</cbc:UBLVersionID><cbc:CustomizationID>TR1.2.1</cbc:CustomizationID>` +
    `<cbc:ProfileID>${e(g.profileId || "EDOVIZBELGE")}</cbc:ProfileID>` +
    `<cbc:ID>${e(belgeNo)}</cbc:ID><cbc:CopyIndicator>false</cbc:CopyIndicator><cbc:UUID>${e(g.uuid)}</cbc:UUID>` +
    `<cbc:IssueDate>${tarih}</cbc:IssueDate><cbc:IssueTime>${saat}</cbc:IssueTime>` +
    `<cbc:CreditNoteTypeCode>${s.alim ? "ALIM" : "SATIM"}</cbc:CreditNoteTypeCode>` +
    notlar +
    xslt +
    istatistik +
    alimEkleri +
    imza +
    duzenleyen +
    musteri +
    odeme +
    fiyatKuru +
    odemeKuru +
    vergi +
    toplamlar +
    satirXml(g) +
    `</CreditNote>`
  );
};

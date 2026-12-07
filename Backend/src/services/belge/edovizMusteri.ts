/**
 * e-Döviz müşterisi ve USD karşılık kuru — ICE'ye giden girdi (`dovizGirdisi`) ile belge önizlemesi (`fisBelgeVerisi`)
 * aynı kuralları kullansın diye tek yerde (yönetici kararı 03.12.2026).
 *
 * Boş kimlik: GİB e-Döviz v1.3 her müşteride 11 haneli TCKN ya da 10 haneli VKN ister; kimliği beyan edilmemiş müşteri boş
 * gönderilemez. Piyasadaki uygulama (Sebat Döviz'in GİB'e giden isimli / isimsiz alım-satım belgeleri, 12.11.2026):
 *   - kimlik yok        → TCKN 11111111111, MUSTERITURU GERCEKKISI
 *   - ünvan yok         → "İSİM BEYAN EDİLMEMİŞTİR"; Person adı "İSİM BEYAN", soyadı "EDİLMEMİŞTİR"
 *   - adres yok         → müessesenin kendi adresi (sokak, ilçe, il, ülke); kimliksiz ve isimsiz müşteride her zaman
 *                         (karttaki yarım adres, ilçe kutusunda posta kodu gibi parçalar belgeye gitmez)
 *   - uyruk yok         → TR (yalnız Türk TCKN'sinde; yabancı kimlik no 99… tahmin edilmez, ön kontrol durdurur)
 * İsimli müşteride Person adı/soyadı boşsa ünvan bölünür: son kelime soyad, öncesi ad (örnekteki gibi).
 * Yalnız pasaportlu (yabancı) müşteriye kimlik uydurulmaz; pasaport numarasıyla gider.
 */

const temiz = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** Kimliği beyan edilmemiş müşterinin GİB'e giden TCKN'si (nihai tüketici) */
export const KIMLIKSIZ_TCKN = "11111111111";
export const ISIM_BEYAN_EDILMEMISTIR = "İSİM BEYAN EDİLMEMİŞTİR";
const ISIMSIZ_AD = "İSİM BEYAN";
const ISIMSIZ_SOYAD = "EDİLMEMİŞTİR";

/** "İsim beyan edilmemiştir", "İSİM BEYAN EDİLMEMİŞTİR.", "Isim beyan edilmemistir" … boş ünvan sayılır. */
export const isimBeyanEdilmemisMi = (unvan: unknown): boolean => {
  const u = temiz(unvan)
    .toLocaleUpperCase("tr-TR")
    .replace(/İ/g, "I").replace(/Ş/g, "S").replace(/Ğ/g, "G").replace(/Ü/g, "U").replace(/Ö/g, "O").replace(/Ç/g, "C")
    .replace(/[.\s]+$/g, "")
    .replace(/\s+/g, " ");
  return u === "" || u === "ISIM BEYAN EDILMEMISTIR";
};

/** Ünvanı Person adı/soyadına böler: son kelime soyad, öncesi ad; tek kelimede soyad "." (GİB soyadı boş kabul etmez). */
export const unvanBol = (unvan: string): { ad: string; soyad: string } => {
  const p = temiz(unvan).split(/\s+/).filter(Boolean);
  if (p.length === 0) return { ad: "", soyad: "" };
  if (p.length === 1) return { ad: p[0], soyad: "." };
  const soyad = p.pop()!;
  return { ad: p.join(" "), soyad };
};

export interface EDovizMusteriKimligi {
  vknTckn: string;
  pasaportNo: string;
  musteriTuru: "GERCEKKISI" | "TUZELKISI";
  unvan: string;
  ad: string;
  soyad: string;
  uyruk: string;
  adres: string;
  ilce: string;
  sehir: string;
  ulke: string;
  /** Kaynak fişte boş olup tamamlanan alanlar (ekranda / günlükte gösterilebilir) */
  tamamlanan: string[];
}

/**
 * Görünüm satırından (VODVZ_GONDERIME_HAZIR_E_DOVIZ_FISI + VODVZ_E_DOVIZ_BELGESI_XSLT) müşteriyi kurar, boş alanları
 * yukarıdaki kurallarla tamamlar. Saf fonksiyon.
 */
export function edovizMusteriKimligi(b: Record<string, any>): EDovizMusteriKimligi {
  const tamamlanan: string[] = [];
  // Görünüm, müşteri kimliği yokken kimlik kolonuna tür etiketi (GERCEKKISI / TUZELKISI) yazıyor. Bu bir TCKN/VKN değildir.
  const kimlikHam = temiz(b.Customer_PartyIdentification_ID || b.Customer_PartyIdentification);
  const turEtiketi = /^(GERCEK_?KISI|TUZEL_?KISI)$/i.test(kimlikHam)
    ? (kimlikHam.toUpperCase().replace("_", "") as "GERCEKKISI" | "TUZELKISI")
    : "";
  let vknTckn = turEtiketi ? "" : kimlikHam;
  const pasaportNo = temiz(b.Customer_PartyIdentification_PassportID);

  const hamUnvan = temiz(b.Customer_PartyName) || temiz(b.UNVAN);
  const isimsiz = isimBeyanEdilmemisMi(hamUnvan);
  let ad = temiz(b.Customer_Person_FirstName);
  let soyad = temiz(b.Customer_Person_FamilyName);
  const adSoyad = [ad, soyad].filter(Boolean).join(" ");
  let unvan = isimsiz ? (adSoyad && !isimBeyanEdilmemisMi(adSoyad) ? adSoyad : "") : hamUnvan;

  let musteriTuru: "GERCEKKISI" | "TUZELKISI";
  if (!vknTckn && !pasaportNo) {
    // Kimlik beyan edilmemiş: nihai tüketici TCKN'si, gerçek kişi (örnek XML'lerin tamamı böyle)
    vknTckn = KIMLIKSIZ_TCKN;
    musteriTuru = "GERCEKKISI";
    tamamlanan.push("TCKN");
  } else {
    // Tür belirtilmemişse kimlikten türetilir: 10 hane VKN tüzel kişi, TCKN/pasaport gerçek kişi.
    musteriTuru = turEtiketi || (vknTckn.length === 10 ? "TUZELKISI" : "GERCEKKISI");
  }

  // VKN'li (tüzel) müşteride ünvan uydurulmaz: şirketin adı yoksa 2.0 ön kontrolü durdurur ("VKN'li müşteride unvan zorunlu")
  if (!unvan && vknTckn.length !== 10) {
    unvan = ISIM_BEYAN_EDILMEMISTIR;
    if (!hamUnvan) tamamlanan.push("Ünvan");
  }
  // TCKN'de (ve pasaportlu gerçek kişide) GİB Person ister: ad ve soyad dolu olmalı
  if (vknTckn.length !== 10 && (!ad || !soyad || isimBeyanEdilmemisMi(adSoyad))) {
    if (isimBeyanEdilmemisMi(unvan)) {
      ad = ISIMSIZ_AD;
      soyad = ISIMSIZ_SOYAD;
    } else {
      const parca = unvanBol(unvan);
      ad = ad || parca.ad;
      soyad = soyad || parca.soyad;
    }
    tamamlanan.push("Ad soyad");
  }

  // Uyruk: fişin F8 Uyruk alanı; boşsa yalnız Türk vatandaşı TCKN'si (99 ile başlamayan 11 hane) TR sayılır.
  let uyruk = temiz(b.Customer_Person_NationalityID).toUpperCase();
  if (!uyruk && /^\d{11}$/.test(vknTckn) && !vknTckn.startsWith("99")) {
    uyruk = "TR";
    tamamlanan.push("Uyruk");
  }

  // Adres: müşterinin il ve ilçesi yoksa müessesenin adresi (örnek XML'de isimsiz müşteri böyle). Sokak yalnız adres tamamen
  // boşsa müesseseden alınır; il/ilçe biri boşsa çift olarak müesseseden gelir (farklı illerin karışmaması için).
  let adres = temiz(b.Customer_StreetName);
  let ilce = temiz(b.Customer_CitySubdivisionName);
  let sehir = temiz(b.Customer_CityName);
  let ulke = temiz(b.Customer_CountryName);
  const fAdres = temiz(b.Supplier_StreetName), fIlce = temiz(b.Supplier_CitySubdivisionName), fSehir = temiz(b.Supplier_CityName);
  const esit = (x: string, y: string) => x.toLocaleUpperCase("tr-TR") === y.toLocaleUpperCase("tr-TR");
  const ayni = (x: string, y: string) => !!x && esit(x, y);
  // Görünüm boş adres parçalarını birleştirip "  No:  Kapı No:" gibi içi boş bir metin verebiliyor: boş sayılır
  if (!adres.replace(/(Kapı\s*No|No)\s*:?/gi, "").replace(/[\s:.,/-]/g, "")) adres = "";
  // İlçe / il kutusunda yalnız rakam (posta kodu 09270, plaka 09) il-ilçe adı değildir: boş sayılır (canlı DSS2026000007641 "09270/ DİDİM")
  if (/^[\d\s./-]*$/.test(ilce)) ilce = "";
  if (/^[\d\s./-]*$/.test(sehir)) sehir = "";
  // İl kutusuna müessesenin ilçesi yazılmış (il "DİDİM", müessese Didim / Aydın): o ilçedir, il müessesenin ili
  if (ayni(sehir, fIlce) && !ayni(sehir, fSehir) && (!ilce || ayni(ilce, fIlce))) {
    ilce = sehir;
    sehir = fSehir;
    tamamlanan.push("İl/ilçe");
  }
  // Kimliği ve adı beyan edilmemiş müşteri (11111111111, İSİM BEYAN EDİLMEMİŞTİR): kartında ne yazarsa yazsın belgede müessesenin
  // adresi (Sebat'ın isimsiz belgeleri ve GİB örneği gibi); karttaki yarım adres parçaları müşterinin adresi değildir.
  const isimsizKimliksiz = vknTckn === KIMLIKSIZ_TCKN && !pasaportNo && isimBeyanEdilmemisMi(unvan);
  if (isimsizKimliksiz && (fAdres || fIlce || fSehir) && (!esit(adres, fAdres) || !esit(ilce, fIlce) || !esit(sehir, fSehir))) {
    adres = fAdres; ilce = fIlce; sehir = fSehir;
    ulke = temiz(b.Supplier_CountryName) || ulke;
    if (!tamamlanan.includes("Adres")) tamamlanan.push("Adres");
  } else if (!adres && !ilce && !sehir) {
    if (fAdres || fIlce || fSehir) {
      adres = fAdres; ilce = fIlce; sehir = fSehir;
      ulke = ulke || temiz(b.Supplier_CountryName);
      tamamlanan.push("Adres");
    }
  } else if (!ilce || !sehir) {
    if (!sehir || sehir.toLocaleUpperCase("tr-TR") === fSehir.toLocaleUpperCase("tr-TR")) {
      sehir = sehir || fSehir;
      ilce = ilce || fIlce;
    } else {
      // Müşteri başka ilde, ilçesi yazılmamış: il merkezi
      ilce = "MERKEZ";
    }
    tamamlanan.push("İl/ilçe");
  }
  ulke = ulke || "Türkiye";

  return { vknTckn, pasaportNo, musteriTuru, unvan, ad, soyad, uyruk, adres, ilce, sehir, ulke, tamamlanan };
}

/**
 * Belgenin görünen TL kuru (1 birim dövizin TL'si). Görünümün nominal kuru miktar × kur ile TL karşılığı arasında 1 TL'den az
 * fark bırakıyorsa nominal kur doğrudur, yuvarlanan TL'dir (5 × 43,5 = 217,5 → 218: kur 43,5 kalır; GİB kuralı için ayrıca
 * hesap kuru 43,6 kullanılır). Fark 1 TL ve üstündeyse yuvarlanan kurdur: TL karşılığı ÷ miktar (6 hane). Neden: firmanın
 * "Kur kuruş sayısı" ayarı 0 iken döviz fişinde TL tutarı yazılınca kur tam sayıya yuvarlanıp kaydediliyor (DovizFisiPage:
 * (109.200 / 2.000).toFixed(0) = 55) ve görünüm KUR'u da bu ayarla yuvarlıyor; müşteriye ödenen tutar 109.200'dür, belgedeki
 * kur 54,60 olmalı. ALIM'da TL karşılığı LineExtension, SATIM'da TaxExclusive. Saf fonksiyon.
 */
export const belgeTlKuru = (nominalKur: number, miktar: number, tlKarsiligi: number): number => {
  const n = Number(nominalKur) || 0, m = Number(miktar) || 0, tl = Number(tlKarsiligi) || 0;
  if (!(m > 0 && tl > 0)) return n;
  if (n > 0 && Math.abs(Math.round(n * m * 100) - Math.round(tl * 100)) < 100) return n;
  return Math.round((tl / m) * 1e6) / 1e6;
};

/**
 * USD karşılık kuru (GİB PricingExchangeRate, döviz → USD): USD belgede 1; diğerlerinde döviz kuru ÷ fişin USD gişe kuru
 * (TODVZ_FIS.GISE_USD_KURU, gerçek veride her fişte dolu). Sağlayıcının görünümündeki PricingExchangeRate USD dışında
 * kullanılamaz (EUR fişinde 1 geliyor: 2.000 EUR → "2.000 USD"). Gişe kuru yoksa 0 (ICE ön kontrolü durdurur). Saf fonksiyon.
 */
export const usdKarsilikKuru = (dovizKodu: string, tlKuru: number, giseUsdKuru: number): number => {
  if (temiz(dovizKodu).toUpperCase() === "USD") return 1;
  return giseUsdKuru > 0 && tlKuru > 0 ? Math.round((tlKuru / giseUsdKuru) * 1e6) / 1e6 : 0;
};

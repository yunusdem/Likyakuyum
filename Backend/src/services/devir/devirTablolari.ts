/**
 * Yıl sonu devri (docs/DEVIR_YOL_HARITASI.md §5): yeni yıl veritabanı eski yılın yedeğinden açılır; tanımlar aynı kimlikle kalır,
 * hareketler boşaltılır, açılış kayıtları yazılır. Bu dosya tablo sınıflandırmasıdır (saf, veritabanı gerekmez).
 *
 * BOSALT: hareket / belge / iz tabloları — yeni yılda boş başlar. Listede olmayan tablo olduğu gibi geçer (tanım sayılır) ve devir raporunda
 * "sınıflandırılmamış tablo" diye listelenir; bakiyeyi etkiliyorsa devir raporu eski kapanışla yeni açılış farkını yakalar, devir geri alınır.
 */
export const BOSALTILACAK_TABLOLAR: readonly string[] = [
  // Döviz fişi
  "TODVZ_FIS", "TODVZ_FIS_SATIRI", "TODVZ_FIS_ARBITRAJ", "TODVZ_MASAK_ISLEM_BILDIRIMI",
  // Sarraf fişi
  "TODVZ_SARRAF_FISI", "TODVZ_SARRAF_FISI_SATIRI", "TODVZ_ODEME_SATIRI", "TODVZ_ODEME_HAREKETI", "TODVZ_URUN_OGESI_ISLEMI",
  // Cari hareket / dekont, kasa hesabı
  "TODVZ_CARI_HAREKET", "TODVZ_CARI_HAREKET_SATIRI", "TODVZ_CARI_DEKONT", "TODVZ_CARI_DEKONT_SATIRI", "TODVZ_ISKELE_CARI_DEKONT_SATIR",
  "TODVZ_HESAP_HAREKETI",
  // Vezne
  "TODVZ_VEZNE_TRANSFERI", "TODVZ_VEZNE_TRANSFERI_SATIRI", "TODVZ_VEZNE_TRANSFER_ONAY_TALEP", "TODVZ_VEZNE_BAKIYE_DUZELTME",
  "TODVZ_VEZNE_PARA_SAYIM", "TODVZ_VEZNE_PARA_SAYIM_SATIRI", "TODVZ_SAYILAN_PARA",
  // Perakende / ticari fiş, ticari stok
  "TODVZ_FATURA", "TODVZ_FATURA_SATIRI", "TODVZ_FATURA_ODEME",
  "TODVZ_STOK_HAREKET", "TODVZ_STOK_GIRIS", "TODVZ_STOK_GIRIS_SATIRI", "TODVZ_STOK_FIRE", "TODVZ_STOK_FIRE_SATIR", "TODVZ_STOK_SAYIM",
  "TODVZ_STOK_SAYIM_SATIR", "TODVZ_STOK_TEDARIKCI_IADE", "TODVZ_STOK_TEDARIKCI_IADE_SATIR", "TODVZ_STOK_PARCALAMA", "TODVZ_STOK_PARCALAMA_SATIR",
  "TODVZ_STOK_EFATURA_ALIM", "TODVZ_TICARI_IADE", "TODVZ_TICARI_IADE_SATIR", "TODVZ_TICARI_VARDIYA", "TODVZ_TICARI_VARDIYA_DUZELTME",
  "TODVZ_HIZLI_SATIS_FIS", "TODVZ_HIZLI_SATIS_BEKLEYEN",
  // Restoran (adisyon); masa / bölge / seçenek tanımları kalır
  "TODVZ_ADISYON", "TODVZ_ADISYON_FIS", "TODVZ_ADISYON_KALEM", "TODVZ_ADISYON_ODEME", "TODVZ_ADISYON_ODEME_SILINEN", "TODVZ_ADISYON_OLAY",
  "TODVZ_ADISYON_ISTEK", "TODVZ_ADISYON_MUTFAK_FIS", "TODVZ_ADISYON_OTURUM_IPTAL",
  // Banka, e-Banka (Vomsis hareketi, POS / sanal POS işlemi, mutabakat eşleşmesi), POS entegrasyonu işlemi, muhasebe
  "TODVZ_BANKA_HAREKET", "TODVZ_BANKA_HAREKET_SATIRI", "TODVZ_EBANKA_HAREKET", "TODVZ_EBANKA_LOG", "TODVZ_EBANKA_POS_HAREKET",
  "TODVZ_EBANKA_VPOS_ISLEM", "TODVZ_EBANKA_MUTABAKAT", "TODVZ_EBANKA_MUTABAKAT_ISARET", "TODVZ_POS_ISLEM", "TODVZ_MUH_FIS", "TODVZ_MUH_FIS_SATIRI",
  // Online sipariş paketleri, Trendyol hak edişi ve ondan yazılan cari kaydı (eşleşme / fiyat tanımları kalır)
  "TODVZ_ONLINE_SIPARIS", "TODVZ_ONLINE_HAKEDIS", "TODVZ_ONLINE_HAKEDIS_CARI",
  // e-Belge (seri / ayar / GİB kullanıcıları kalır)
  "TODVZ_EBELGE_GIDEN", "TODVZ_EBELGE_GELEN", "TODVZ_EBELGE_KAYNAK", "TODVZ_EBELGE_LOG", "TODVZ_EBELGE_ARSIV", "TODVZ_EBELGE_KUYRUK", "TODVZ_E_FATURA_LOG",
  // İz kayıtları, onaylar, mobil emirler, rapor ara tabloları
  "TODVZ_LOG_CARI_DEKONT", "TODVZ_LOG_CARI_HAREKET", "TODVZ_LOG_FIS", "TODVZ_LOG_HESAP_HAREKETI", "TODVZ_LOG_KNSK_SORGULAMA", "TODVZ_LOG_KULLANICI",
  "TODVZ_LOG_TANIM", "TODVZ_LOG_TRANSFER", "TODVZ_GIB_VKN_SORGU_LOG", "TODVZ_ISLEM_ONAY", "LKY_MOBIL_EMIR", "LKY_MOBIL_EMIR_SATIRI",
  "TODVZ_RPT_FIRMA", "TODVZ_RPT_FIS", "TODVZ_RPT_FIS_SATIRI", "TODVZ_RPT_MERKEZ_KUR",
];

/**
 * Bilinen tanım / ayar tabloları: olduğu gibi geçer (bazıları devirde ayrıca düzenlenir: kur, numaratör, vezne bakiyesi, kartlar). Yalnız
 * "sınıflandırılmamış tablo" uyarısı için: listede de BOSALT'ta da olmayan tablo raporda adıyla geçer.
 */
export const KORUNAN_TABLOLAR: readonly string[] = [
  "LKY_SEMA_SURUMU", "LKY_LISANS", "LKY_DURUM", "LKY_MOBIL_AYAR", "LKY_MOBIL_CARI_AYAR", "LKY_MOBIL_CARI_MAKAS", "LKY_MOBIL_URUN",
  "LKY_DESTEK_KUYRUK", "LKY_DESTEK_OKUMA", "LKY_DESTEK_ONBELLEK", "LKY_DEVIR", "LKY_DEVIR_ACILIS", "LKY_DEVIR_MALIYET", "LKY_DEVIR_SINIR",
  "TODVZ_ALTIN_URUN", "TODVZ_OZEL_URUN", "TODVZ_URUN_OGESI", "TODVZ_URUN_RESIM", "TODVZ_BANKA", "TODVZ_BANKNOT", "TODVZ_BELGE_SABLON",
  "TODVZ_CARI_KART", "TODVZ_KAYITSIZ_MUSTERI", "TODVZ_DEVIR_AYARLARI", "TODVZ_DOKUMAN", "TODVZ_EBANKA_AYAR", "TODVZ_EBANKA_BANKA",
  "TODVZ_EBANKA_CARI_IBAN", "TODVZ_EBANKA_HAREKET_TIPI", "TODVZ_EBANKA_HESAP", "TODVZ_EBELGE_AYAR", "TODVZ_EBELGE_SERI", "TODVZ_EKRAN_RAPORU",
  "TODVZ_FOREKS_PARA_KODU", "TODVZ_GIB_KULLANICI", "TODVZ_ISKELE_GIB_KULLANICI", "TODVZ_GIRIS_SIRASI", "TODVZ_GRID", "TODVZ_HESAP",
  "TODVZ_HIZLI_SATIS_AYAR", "TODVZ_HIZLI_SATIS_BUTON", "TODVZ_HIZLI_SATIS_SEKME", "TODVZ_HIZLI_SATIS_YETKI", "TODVZ_IMGE", "TODVZ_ISKONTO",
  "TODVZ_ISTATISTIK", "TODVZ_KONSOLIDE_VERITABANI", "TODVZ_KULLANICI", "TODVZ_KULLANICI_CARI", "TODVZ_KULLANICI_GORUNUM", "TODVZ_KUR",
  "TODVZ_KUR_TABLOSU", "TODVZ_KUR_KAYNAK_AYAR", "TODVZ_KUR_KOMISYON", "TODVZ_LOG_MASAK_LISTE_ZAMANI", "TODVZ_MASAK_KARA_LISTE", "TODVZ_MUH_HESAP",
  "TODVZ_NUMERATOR", "TODVZ_ODEME_ARACI", "TODVZ_PANO", "TODVZ_PANO_SATIRI", "TODVZ_PARA", "TODVZ_POS_CIHAZI", "TODVZ_RAPOR_ARAMA",
  "TODVZ_RAPOR_PARAM_DEGERI", "TODVZ_STOK_AYAR", "TODVZ_STOK_BARKOD", "TODVZ_STOK_BIRIM", "TODVZ_STOK_CARI_FIYAT_LISTESI",
  "TODVZ_STOK_EFATURA_ESLESME", "TODVZ_STOK_FIYAT_GECMISI", "TODVZ_STOK_FIYAT_LISTESI", "TODVZ_STOK_GRUP", "TODVZ_STOK_KAMPANYA",
  "TODVZ_STOK_KAMPANYA_HEDEF", "TODVZ_STOK_KART", "TODVZ_STOK_KART_FIYAT", "TODVZ_STOK_PARCALAMA_SABLON", "TODVZ_STOK_PARCALAMA_SABLON_SATIR",
  "TODVZ_STOK_RECETE", "TODVZ_STOK_YETKI", "TODVZ_TABLO_MADDESI", "TODVZ_TANIM", "TODVZ_TANIM_VERGI_SINIRI", "TODVZ_TERAZI_BARKOD",
  "TODVZ_ULKE", "TODVZ_VEZNE", "TODVZ_VEZNE_BAKIYE", "TODVZ_YAZICI", "TODVZ_ADISYON_AYAR", "TODVZ_ADISYON_BOLGE", "TODVZ_ADISYON_GARSON",
  "TODVZ_ADISYON_GRUP_YER", "TODVZ_ADISYON_HAZIRLIK", "TODVZ_ADISYON_KART_SECENEK", "TODVZ_ADISYON_MASA", "TODVZ_ADISYON_PORSIYON",
  "TODVZ_ADISYON_SECENEK", "TODVZ_ADISYON_SECENEK_GRUP", "YWS_FIRMA", "YWS_SON", "YWS_SON_GECICI", "YWS_SON_KUR",
  // Uygulamanın ilk kullanımda açtığı tanım tabloları (göçte yok): ayar, banko, e-Banka POS terminali ve ödeme bağlantısı (süresi dolmamış
  // bağlantı yeni yılda da ödenebilsin), e-Belge kod / NACE / taslak / KNSK, etiket, fotoğraf, GİB hesabı ve VKN önbelleği, MASAK listesi,
  // menü, POS entegrasyonu terminal / eşleme, online sipariş ürün eşleşmesi, fiyatı ve mağazadaki satış durumu
  "TODVZ_AYAR", "TODVZ_BANKO", "TODVZ_EBANKA_POS_TERMINAL", "TODVZ_EBANKA_VPOS_LINK", "TODVZ_EBELGE_KNSK", "TODVZ_EBELGE_KOD", "TODVZ_EBELGE_NACE",
  "TODVZ_EBELGE_TASLAK", "TODVZ_ETIKET_GRUP_NO", "TODVZ_ETIKET_SABLON", "TODVZ_FOTOGRAF", "TODVZ_GIB_HESAP", "TODVZ_GIB_VKN_SORGU",
  "TODVZ_MASAK_GUNCELLEME", "TODVZ_MASAK_LISTE", "TODVZ_MENU", "TODVZ_POS_BANKA_ESLEME", "TODVZ_POS_TERMINAL", "TODVZ_POS_TERMINAL_VEZNE",
  "TODVZ_ONLINE_URUN", "TODVZ_ONLINE_FIYAT", "TODVZ_ONLINE_MAGAZA_URUN",
  // Teraziler, teraziye son aktarılan hâl ve onay bekleyen aktarım (göç 064, docs/TERAZI_ENTEGRASYON_YOL_HARITASI.md)
  "TODVZ_TERAZI", "TODVZ_TERAZI_AKTARIM", "TODVZ_TERAZI_AKTARIM_TASLAK",
];

/** Stok kartıyla birlikte silinen kendi alt kayıtları (kart devretmezse) */
export const STOK_KART_ALT_TABLOLARI: readonly string[] = [
  "TODVZ_STOK_BARKOD", "TODVZ_STOK_BIRIM", "TODVZ_STOK_KART_FIYAT", "TODVZ_STOK_FIYAT_GECMISI", "TODVZ_STOK_EFATURA_ESLESME",
];

/** Kartı kullanan ve kalan bir kayıt varsa kart silinmez (devreder; raporda "başka kayıtta kullanıldığı için geçti") */
export const KART_KULLANIMLARI: Record<"cari" | "stok", { tablo: string; kolon: string }[]> = {
  cari: [
    { tablo: "TODVZ_POS_CIHAZI", kolon: "CARI_KART_ID" },
    { tablo: "TODVZ_CARI_KART", kolon: "BANKA_HESABI_ID" },
    { tablo: "TODVZ_CARI_KART", kolon: "YETKILI_KISI_ID" },
    { tablo: "TODVZ_STOK_KART", kolon: "TEDARIKCI_CARI_ID" },
    { tablo: "TODVZ_STOK_CARI_FIYAT_LISTESI", kolon: "CARI_KART_ID" },
    { tablo: "TODVZ_EBANKA_CARI_IBAN", kolon: "CARI_KART_ID" },
    { tablo: "TODVZ_EBANKA_HAREKET_TIPI", kolon: "CARI_KART_ID" },
    { tablo: "TODVZ_KULLANICI_CARI", kolon: "CARI_KART_ID" },
    { tablo: "TODVZ_BANKA", kolon: "BANKA_ADI_ID" },
  ],
  stok: [
    { tablo: "TODVZ_STOK_RECETE", kolon: "STOK_KART_ID" },
    { tablo: "TODVZ_STOK_RECETE", kolon: "MALZEME_STOK_KART_ID" },
    { tablo: "TODVZ_STOK_PARCALAMA_SABLON", kolon: "STOK_KART_ID" },
    { tablo: "TODVZ_STOK_PARCALAMA_SABLON_SATIR", kolon: "STOK_KART_ID" },
    { tablo: "TODVZ_STOK_KAMPANYA_HEDEF", kolon: "STOK_KART_ID" },
    { tablo: "TODVZ_ADISYON_KART_SECENEK", kolon: "STOK_KART_ID" },
    { tablo: "TODVZ_ADISYON_PORSIYON", kolon: "STOK_KART_ID" },
  ],
};

/** Tablo sınıfı */
export const tabloSinifi = (ad: string): "BOSALT" | "KORU" | "BILINMIYOR" => {
  const u = ad.toUpperCase();
  if (BOSALTILACAK_TABLOLAR.includes(u)) return "BOSALT";
  if (KORUNAN_TABLOLAR.includes(u)) return "KORU";
  // Yalnız iz kayıtları ad kuralıyla: TODVZ_LOG_* yeni yılda boş başlar (masak liste zamanı hariç, listede)
  if (/^TODVZ_LOG_/.test(u)) return "BOSALT";
  return "BILINMIYOR";
};

/** Adın içindeki eski yıl yenisiyle değişir (yalnız 4 haneli tam yıl; "R2026_dvz" → "R2027_dvz", "DAA2026" → "DAA2027"). Yıl yoksa null. */
export const yilDegistir = (ad: string, eskiYil: number, yeniYil: number): string | null => {
  const s = String(ad ?? "");
  const desen = new RegExp(`(^|[^0-9])${eskiYil}(?=[^0-9]|$)`);
  if (!desen.test(s)) return null;
  return s.replace(new RegExp(`(^|[^0-9])${eskiYil}(?=[^0-9]|$)`, "g"), (_m, on) => `${on}${yeniYil}`);
};

/**
 * Veritabanı adından yıl: "R2026_dvz" → 2026. Adda tam bir yıl yoksa null (devir ekranı adın elle yazılmasını ister; firma
 * yöneticisi adı değiştiremez, K1).
 */
export const adinYili = (ad: string): number | null => {
  const m = /(^|[^0-9])((?:19|20)\d{2})(?=[^0-9]|$)/.exec(String(ad ?? ""));
  return m ? Number(m[2]) : null;
};

/**
 * Firmanın yılı olarak sayılan ad yılı: yalnız takvime yakınsa (±1). Eski programın sabit adları (R2016_dvz, A2016_dvz: 2016'dan beri
 * her yıl aynı veritabanı) yıl değildir; o firmanın yılı takvimden bulunur ve 15.12 hatırlatması "2017 devri" demez (10.12.2026, LIKYA01).
 */
export const gecerliAdYili = (ad: string, takvimYili: number): number | null => {
  const y = adinYili(ad);
  return y !== null && Math.abs(y - takvimYili) <= 1 ? y : null;
};

/**
 * Yeni yıl veritabanı / firma kodu önerisi (K1, K7): adın içindeki yıl değişir; adda eski yıldan daha eski bir yıl varsa (eski programın
 * sabit adı, R2016_dvz) o yeni yılla değişir (R2027_dvz); yıl yoksa sona yeni yıl eklenir.
 */
export const yeniAdOnerisi = (ad: string, eskiYil: number, yeniYil: number, enUzun = 128): string => {
  const d = yilDegistir(ad, eskiYil, yeniYil);
  if (d) return d.slice(0, enUzun);
  const ham = adinYili(ad);
  const s = ham !== null && ham < eskiYil ? yilDegistir(ad, ham, yeniYil) : null;
  if (s) return s.slice(0, enUzun);
  const ek = `_${yeniYil}`;
  // "_dvz" sonu korunur: alan kodu veritabanı adından bu sonla çıkarılır (utils/alanKodu.ts)
  const m = /^(.*?)(_dvz)$/i.exec(String(ad));
  const govde = m ? m[1] : String(ad), son = m ? m[2] : "";
  return `${govde.slice(0, Math.max(1, enUzun - ek.length - son.length))}${ek}${son}`;
};

/** Yerel (İstanbul) takvimle bir günün sonu / başı — kesim ve açılış tarihleri gün olarak tutulur (raporlar gün karşılaştırır) */
export const gunMetni = (d: Date): string => {
  const t = new Date(d.getTime() + 3 * 3600_000);
  return t.toISOString().slice(0, 10);
};

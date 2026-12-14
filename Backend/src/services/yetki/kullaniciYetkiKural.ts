/**
 * Kullanıcı kartı yetkileri (TODVZ_KULLANICI, eski programla ortak) — saf kurallar; ön yüz de içe aktarır.
 * docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4. Yönetici (kartta Sistem Yöneticisi) her yetkiye sahiptir, kur / milyem sınırı dahil;
 * MASAK uyarısı yetki değil, herkeste kalır. Merkezdeki Firma Yöneticisi (firmanın tek yetkilisi) tam yetki VERMEZ, yalnız kart
 * yönetimi / kullanıcı açma / şifre sıfırlama hakkıdır (26.11.2026 kullanıcı kararı; Y3'teki "Firma Yöneticisi de muaf" kalktı:
 * otomatik giriş kaydı herkesi Firma Yöneticisi yaptığından yöneticinin kartlarda koyduğu kısıtlar hiç işlemiyordu).
 */

export type KurYetkisiTuru = "Var" | "Yok" | "Esnek" | "Yüzde" | "Limitli";
export type MilyemYetkisiTuru = "Var" | "Yok" | "Yüzde" | "Limitli";

/** Menü yetkisi kolonu (kullanıcı DTO'sundaki menuPerms alanı) */
export type MenuYetkiAlani =
  | "mainMenu"
  | "cashier"
  | "safe"
  | "exchange"
  | "accounts"
  | "admin"
  | "accounting"
  | "reports"
  | "consolidatedReports"
  | "techOps";

export interface KullaniciYetkisi {
  yonetici: boolean;
  /** Ham menü yetkisi değerleri (harf listesi / NULL / eski ekranın metni) */
  menu: Partial<Record<MenuYetkiAlani, string | null>>;
  /** İşlem gösterme gün sayısı; 0 sınırsız */
  gosterimGunu: number;
  /**
   * Her kullanıcıda true: tarih değiştirme yetkisi kalktı, hiçbir fiş ekranı tarihi kilitlemez, sunucu da denetlemez
   * (docs/FIS_TARIH_VE_DURBUN_YOL_HARITASI.md T1). Kullanıcı kartındaki kutu ve TARIH_DEGISTIRME_YETKISI kalır, etkisizdir (T4).
   */
  tarihDegistirme: boolean;
  fisNoDegistirme: boolean;
  tutarDegistirme: boolean;
  bankaHesabiSecme: boolean;
  komisyonAlma: boolean;
  /** Kullanıcı kartındaki komisyon oranı (yüzde); 0 = istatistik oranı */
  komisyonOrani: number;
  cariBakiye: boolean;
  acikVadeli: boolean;
  supheliIslem: boolean;
  caprazKurKontroluYok: boolean;
  vezneSonIslemler: boolean;
  kendiKayitlari: boolean;
  cariSinirlamaTipi: number;
  atananCariIdler: number[];
  kurYetkisi: KurYetkisiTuru;
  /** Limitli / Yüzde kur yetkisinde gişe kurundan en çok sapma (yüzde) */
  kurTolerans: number;
  milyemYetkisi: MilyemYetkisiTuru;
  /** Limitli / Yüzde milyem yetkisinde en çok sapma (yüzde) */
  milyemTolerans: number;
  giseKuruDisinda: boolean;
  sapmaUyarisiYok: boolean;
  masakUyarisi: boolean;
  calismaAlani: boolean;
  /**
   * Harf kolonuna sığmayan, kendi kutusuyla açılıp kapanan menü maddeleri ("vezne:R" → açık mı). Anahtar yoksa madde
   * BAGLI_MADDELER'deki maddeye uyar. Kullanıcı görünümü tablosundan okunur (AYRI_MADDELER).
   */
  ozelMaddeler?: Partial<Record<string, boolean>>;
}

/** Sistem yöneticisi ya da kısıtsız kullanıcı */
export const TAM_YETKI: KullaniciYetkisi = {
  yonetici: true,
  menu: {},
  gosterimGunu: 0,
  tarihDegistirme: true,
  fisNoDegistirme: true,
  tutarDegistirme: true,
  bankaHesabiSecme: true,
  komisyonAlma: true,
  komisyonOrani: 0,
  cariBakiye: true,
  acikVadeli: true,
  supheliIslem: true,
  caprazKurKontroluYok: true,
  vezneSonIslemler: true,
  kendiKayitlari: false,
  cariSinirlamaTipi: 0,
  atananCariIdler: [],
  kurYetkisi: "Var",
  kurTolerans: 0,
  milyemYetkisi: "Var",
  milyemTolerans: 0,
  giseKuruDisinda: true,
  sapmaUyarisiYok: true,
  masakUyarisi: true,
  calismaAlani: true,
};

const evet = (v: unknown): boolean => v === true || v === 1 || v === "1" || v === "true";
const sayi = (v: unknown): number => {
  if (typeof v === "string") {
    const n = Number(v.trim().replace(/,/g, "."));
    return Number.isFinite(n) ? n : 0;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** KUR_YETKISI kodu (0: Var, 1: Yok, 2: Esnek, 3: Yüzde) */
export const kurYetkisiKoddan = (v: unknown): KurYetkisiTuru => {
  const s = String(v ?? "").trim();
  if (s === "Var" || s === "Yok" || s === "Esnek" || s === "Yüzde") return s;
  if (s === "Limitli") return "Yüzde";
  if (s === "1") return "Yok";
  if (s === "2") return "Esnek";
  if (s === "3") return "Yüzde";
  return "Var";
};
export const kurYetkisiKoda = (v: unknown): number => {
  const t = kurYetkisiKoddan(v);
  return t === "Yok" ? 1 : t === "Esnek" ? 2 : (t === "Yüzde" || t === "Limitli") ? 3 : 0;
};

/** MILYEM_YETKISI kodu (0: Var, 1: Yok, 2: Yüzde) */
export const milyemYetkisiKoddan = (v: unknown): MilyemYetkisiTuru => {
  const s = String(v ?? "").trim();
  if (s === "Var" || s === "Yok" || s === "Yüzde") return s;
  if (s === "Limitli") return "Yüzde";
  if (s === "1") return "Yok";
  if (s === "2" || s === "3") return "Yüzde";
  return "Var";
};
export const milyemYetkisiKoda = (v: unknown): number => {
  const t = milyemYetkisiKoddan(v);
  return t === "Yok" ? 1 : t === "Yüzde" ? 2 : 0;
};

/** Oturum profilindeki kullanıcı (UserProfileDto) → yetki */
export const yetkiProfilden = (u: any): KullaniciYetkisi => {
  if (!u) return { ...TAM_YETKI, yonetici: false };
  const isAdmin = Boolean(u.isSysAdmin || u.role === "admin");
  const base = isAdmin ? TAM_YETKI : null;
  const kurYetkisi = isAdmin ? "Var" : kurYetkisiKoddan(u.ratePermType);
  const kurTolerans = isAdmin ? 0 : Math.max(0, sayi(u.ratePermValue));
  const milyemYetkisi = isAdmin ? "Var" : milyemYetkisiKoddan(u.milyemPermType);
  const milyemTolerans = isAdmin ? 0 : Math.max(0, sayi(u.milyemPermValue));

  return {
    yonetici: isAdmin,
    menu: { ...(u.menuPerms || (base ? base.menu : {})) },
    gosterimGunu: u.displayDays !== undefined ? Math.max(0, Math.trunc(sayi(u.displayDays))) : (base ? base.gosterimGunu : 0),
    tarihDegistirme: u.hasDateChangePerm !== undefined ? evet(u.hasDateChangePerm) : (base ? base.tarihDegistirme : false),
    fisNoDegistirme: u.hasSlipNoChangePerm !== undefined ? evet(u.hasSlipNoChangePerm) : (base ? base.fisNoDegistirme : false),
    tutarDegistirme: u.hasSlipAmountChangePerm !== undefined ? evet(u.hasSlipAmountChangePerm) : (base ? base.tutarDegistirme : false),
    bankaHesabiSecme: u.hasSlipBankAccountPerm !== undefined ? evet(u.hasSlipBankAccountPerm) : (base ? base.bankaHesabiSecme : false),
    komisyonAlma: u.hasCommissionPerm !== undefined ? evet(u.hasCommissionPerm) : (base ? base.komisyonAlma : false),
    komisyonOrani: u.commissionRate !== undefined ? Math.max(0, sayi(u.commissionRate)) : 0,
    cariBakiye: isAdmin || (u.canViewAccountBalance !== undefined ? evet(u.canViewAccountBalance) : true),
    acikVadeli: u.canViewOpenTermTrans !== undefined ? evet(u.canViewOpenTermTrans) : (base ? base.acikVadeli : false),
    supheliIslem: u.isSuspiciousTransAuth !== undefined ? evet(u.isSuspiciousTransAuth) : (base ? base.supheliIslem : false),
    caprazKurKontroluYok: u.noCrossRateCheck !== undefined ? evet(u.noCrossRateCheck) : (base ? base.caprazKurKontroluYok : false),
    vezneSonIslemler: isAdmin || (u.hasVezneLastTransactionsPerm !== undefined ? evet(u.hasVezneLastTransactionsPerm) : (base ? base.vezneSonIslemler : false)),
    kendiKayitlari: !isAdmin && (u.hasOnlyOwnRecordsPerm !== undefined ? evet(u.hasOnlyOwnRecordsPerm) : (u.onlyOwnRecords !== undefined ? evet(u.onlyOwnRecords) : false)),
    cariSinirlamaTipi: !isAdmin && u.cariSinirlamaTipi !== undefined ? Number(u.cariSinirlamaTipi) : 0,
    atananCariIdler: !isAdmin && Array.isArray(u.atananCariIdler) ? u.atananCariIdler.map(Number) : [],
    kurYetkisi,
    kurTolerans,
    milyemYetkisi,
    milyemTolerans,
    // Yönetici gişe aralığına çekilmez (sunucudaki yetkiSatirdan gibi) (ortak alan denetimi 19.11.2026, #21)
    giseKuruDisinda: isAdmin || evet(u.canBeOutsideCounterRate),
    sapmaUyarisiYok: evet(u.noDeviationWarning),
    masakUyarisi: evet(u.hasMasakWarning),
    calismaAlani: evet(u.hasWorkspacePerm),
    ozelMaddeler: ozelMaddelerKodlardan(Array.isArray(u.gorunumKapali) ? u.gorunumKapali : []),
  };
};

/** TODVZ_KULLANICI satırı → yetki (sunucu). Yönetici yalnız kartta Sistem Yöneticisi olandır. */
export const yetkiSatirdan = (r: any): KullaniciYetkisi => {
  if (!r) return { ...TAM_YETKI, yonetici: false };
  const yonetici = evet(r.SISTEM_YONETICISI);
  const kurYetkisi = yonetici ? "Var" : kurYetkisiKoddan(r.KUR_YETKISI);
  const kurTolerans = yonetici ? 0 : Math.max(0, sayi(r.KUR_TOLERANS_ORANI));
  const milyemYetkisi = yonetici ? "Var" : milyemYetkisiKoddan(r.MILYEM_YETKISI);
  const milyemTolerans = yonetici ? 0 : Math.max(0, sayi(r.MILYEM_TOLERANS_ORANI));
  return {
    yonetici,
    menu: {
      mainMenu: r.ANA_MENU_YETKISI ?? (yonetici ? "Tam Yetki" : null),
      cashier: r.VEZNE_ISLEMLERI_YETKISI ?? (yonetici ? "Tam Yetki" : null),
      safe: r.KASA_ISLEMLERI_YETKISI ?? (yonetici ? "Tam Yetki" : null),
      exchange: r.KUR_ISLEMLERI_YETKISI ?? (yonetici ? "Tam Yetki" : null),
      accounts: r.CARI_ISLEMLER_YETKISI ?? (yonetici ? "Tam Yetki" : null),
      admin: r.YONETICI_ISLEMLERI_YETKISI ?? (yonetici ? "Tam Yetki" : null),
      accounting: r.MUHASEBE_YETKISI ?? (yonetici ? "Tam Yetki" : null),
      reports: r.RAPORLAR_YETKISI ?? (yonetici ? "Tam Yetki" : null),
      consolidatedReports: r.KONSOLIDE_RAPORLAR_YETKISI ?? (yonetici ? "Tam Yetki" : null),
      techOps: r.TEKNIK_ISLEMLER_YETKISI ?? (yonetici ? "Tam Yetki" : null),
    },
    gosterimGunu: Math.max(0, Math.trunc(sayi(r.FIS_GOSTERME_GUN_SAYISI))),
    tarihDegistirme: evet(r.TARIH_DEGISTIRME_YETKISI),
    fisNoDegistirme: evet(r.FIS_NO_DEGISTIRME_YETKISI) || yonetici,
    tutarDegistirme: evet(r.FIS_TUTAR_DEGISTIRME_YETKISI) || yonetici,
    bankaHesabiSecme: evet(r.FIS_BANKA_HESABI_SECME_YETKISI) || yonetici,
    komisyonAlma: evet(r.KOMISYON_ALMA_YETKISI) || yonetici,
    komisyonOrani: Math.max(0, sayi(r.KOMISYON_ORANI)),
    cariBakiye: r.CARI_BAKIYE_GOREBILIR != null ? (evet(r.CARI_BAKIYE_GOREBILIR) || yonetici) : true,
    acikVadeli: evet(r.ACIK_VADELI_ISLEM_GOREBILIR) || yonetici,
    supheliIslem: evet(r.SUPHELI_ISLEMLER_YETKILISI) || yonetici,
    caprazKurKontroluYok: evet(r.CAPRAZ_KUR_KONTROLU_YOK) || yonetici,
    vezneSonIslemler: evet(r.VEZNE_SON_ISLEMLER_YETKISI) || yonetici,
    kendiKayitlari: !yonetici && (evet(r.KENDI_KAYITLARI_YETKISI) || evet(r.YALNIZ_KENDI_KAYITLARI)),
    cariSinirlamaTipi: !yonetici && r.CARI_SINIRLAMA_TIPI != null ? Number(r.CARI_SINIRLAMA_TIPI) : 0,
    atananCariIdler: !yonetici && Array.isArray(r.atananCariIdler) ? r.atananCariIdler.map(Number) : [],
    kurYetkisi,
    kurTolerans,
    milyemYetkisi,
    milyemTolerans,
    giseKuruDisinda: evet(r.GISE_KURU_DISINDA_OLABILIR) || yonetici,
    sapmaUyarisiYok: evet(r.SAPMA_UYARISI_VERILMESIN) || yonetici,
    masakUyarisi: evet(r.MASAK_UYARISI_VERSIN),
    calismaAlani: evet(r.ALAN_ISLEMLERI_YETKISI) || yonetici,
  };
};

// ───────────────────────────── Menü yetkileri (harf listesi) ─────────────────────────────

/** Bir menü kolonunun yazabildiği en çok harf (varchar(16)) */
export const MENU_HARF_SINIRI = 16;
export const MENU_HARFLERI = "ABCDEFGHIJKLMNOP";
/** Eski programın "hepsi" listesi: bu harflerin hepsi varsa menüde tam yetki (K6) */
const ESKI_HEPSI = "ABCDEFGHIJKLMN";
/** Hiçbir madde açık değil */
export const HIC_YETKI = "-";

/** Yeni ekranın yazdığı kısıtlı listenin sonundaki işaret: katı okunur (K6 kuralı uygulanmaz); eski program harf saymaz */
export const KATI_ISARET = "*";

/**
 * Harf listesi çözümü: null = tam yetki, boş küme = hiçbiri. İşaretsiz liste eski programındır: A–N'nin hepsi varsa
 * tam sayılır (K6, N sonrası maddeler lisansta açıksa açık). "*" ile biten liste yeni ekranındır, yalnız harfleri açar.
 */
export const harfListesi = (deger: unknown): Set<string> | null => {
  if (deger === null || deger === undefined) return null;
  const s = String(deger).trim();
  if (!s) return null;
  if (s === HIC_YETKI || s.toLocaleLowerCase("tr-TR") === "yetki yok") return new Set();
  // Harf listesi değilse (yeni ekranın eskiden yazdığı "Tam Yetki", "Kısıtlı"…) kısıtsız sayılır
  const m = /^([A-Z]+)(\*?)$/.exec(s);
  if (!m) return null;
  const kume = new Set(m[1].split(""));
  if (!m[2] && [...ESKI_HEPSI].every((h) => kume.has(h))) return null;
  return kume;
};

/**
 * Kullanıcı kartına yazılacak menü yetkisi değeri (eski programın okuyabileceği biçim): harf listesi olduğu gibi;
 * boş (kartta NULL'dı) → NULL kalır; "Yetki Yok" → "-"; harf dışı metin ("Tam Yetki", "Kısıtlı"…) → A–P. Yeni ekran
 * eskiden bu metinleri yazıyordu, eski program onları harf sanıp kullanıcıyı yetkisiz bırakıyordu.
 */
export const menuDegeriYaz = (v: unknown): string | null => {
  const s = String(v ?? "").trim();
  if (!s) return null;
  if (s === HIC_YETKI || /^[A-Z]+\*?$/.test(s)) return s.slice(0, MENU_HARF_SINIRI);
  if (s.toLocaleLowerCase("tr-TR") === "yetki yok") return HIC_YETKI;
  return MENU_HARFLERI;
};

export const harfAcik = (deger: unknown, harf: string): boolean => {
  const l = harfListesi(deger);
  return l === null || l.has(harf);
};

/** Ana menü (DashboardRoute key) → özgün harfi ve madde kolonu (null: yalnız ana menü harfiyle) */
export const ANA_MENULER: Record<string, { harf: string; alan: MenuYetkiAlani | null }> = {
  vezne: { harf: "A", alan: "cashier" },
  kasa: { harf: "B", alan: "safe" },
  kur: { harf: "C", alan: "exchange" },
  cari: { harf: "D", alan: "accounts" },
  yonetici: { harf: "E", alan: "admin" },
  banka: { harf: "F", alan: null },
  raporlar: { harf: "G", alan: "reports" },
  ebelge: { harf: "H", alan: null },
  etiket: { harf: "I", alan: null },
  perakende: { harf: "J", alan: null },
  ticari: { harf: "K", alan: null },
  ayarlar: { harf: "L", alan: "techOps" },
  // Restorant (eski programda yok; 26.11.2026): ana menü harfi M — kullanıcı kartında "Ana menü" altında aç / kapa. Eskiden tabloda
  // yoktu ve her kullanıcıya açık sayılıyordu; Ticari kayıt uçları Restorant menüsünü de kabul ettiği için yetki burada denetlenir.
  adisyon: { harf: "M", alan: null },
};

/**
 * Kolonun sığmadığı maddeler (16 harf sonrası, Türkçe harfler) bağlı oldukları maddenin yetkisini alır. "P" aynı ana
 * menünün maddesi, "kur:A" başka ana menünün maddesi (aynı sayfa orada da var; ana menüsü de açık olmalı).
 * docs/YETKI_DASHBOARD_ISCILIK_YOL_HARITASI.md Y5
 */
export const BAGLI_MADDELER: Record<string, Record<string, string>> = {
  vezne: {
    "Ö": "M", // Vezne İzleme → Vezne Bakiye Raporu
    Q: "P", // Kur Sapma Raporu → Kur Kontrolü
    R: "A", // Hızlı Satış (Sarraf) → Sarraf Fişi Kayıt
    S: "E", // Hızlı Satış (Döviz) → Döviz Fişi Kayıt
    T: "kur:A", U: "kur:B", "Ü": "kur:C", V: "kur:D", Y: "kur:E", Z: "kur:F", W: "kur:G",
  },
};

/**
 * Kendi kutusuyla açılıp kapanan maddeler (docs/SARRAF_GERI_BILDIRIM_1312.md K4). Eski programla ortak harf kolonu 16 harfle
 * dolu olduğundan seçim kullanıcı görünümü tablosunda (TODVZ_KULLANICI_GORUNUM) saklanır: kapalı = maddenin modül kodu (sayfa
 * ve üst çubuk kısayolu da kapanır), açık = "izin:" kodu. İkisi de yoksa madde BAGLI_MADDELER'deki maddeye uyar (eski davranış;
 * mevcut kullanıcılarda yetki kendiliğinden genişlemez). Açıkken bağlı madde kapalı olsa da açıktır (bağımsız).
 */
export const AYRI_MADDELER: { anahtar: string; kapaliKod: string; acikKod: string }[] = [
  { anahtar: "vezne:R", kapaliKod: "vezne:hizli-satis/sarraf", acikKod: "izin:vezne/hizli-satis/sarraf" },
];
export const AYRI_MADDE_KODLARI: string[] = AYRI_MADDELER.flatMap((m) => [m.kapaliKod, m.acikKod]);

/** Görünüm kodlarından ayrı maddelerin durumu (yalnız kaydı olanlar) */
export const ozelMaddelerKodlardan = (kodlar: Iterable<string>): Partial<Record<string, boolean>> => {
  const k = new Set(kodlar);
  const sonuc: Partial<Record<string, boolean>> = {};
  for (const m of AYRI_MADDELER) {
    if (k.has(m.acikKod)) sonuc[m.anahtar] = true;
    else if (k.has(m.kapaliKod)) sonuc[m.anahtar] = false;
  }
  return sonuc;
};

/** Ayrı maddelerin durumundan görünüm kodları (undefined: kayıt yok, bağlı maddeye uyar) */
export const ozelMaddeKodlari = (durum: Partial<Record<string, boolean>>): string[] =>
  AYRI_MADDELER.flatMap((m) => (durum[m.anahtar] === true ? [m.acikKod] : durum[m.anahtar] === false ? [m.kapaliKod] : []));

/** Yalnız yöneticiye açık ana menüler (eski programda harfi yok): Y7 */
export const YALNIZ_YONETICI_MENULERI = ["mobil"];

/** Bağlı maddenin ekranda yazımı: "M" → "M", "kur:A" → "Kur › A" */
export const bagliMaddeYazisi = (bag: string): string => {
  const [k, h] = bag.includes(":") ? bag.split(":") : ["", bag];
  return k ? `${k.charAt(0).toLocaleUpperCase("tr-TR")}${k.slice(1)} › ${h}` : h;
};

/** Ana menü açık mı (ANA_MENU_YETKISI) */
export const anaMenuAcik = (y: KullaniciYetkisi, anaKey: string): boolean => {
  if (y.yonetici) return true;
  if (YALNIZ_YONETICI_MENULERI.includes(anaKey)) return false;
  const a = ANA_MENULER[anaKey];
  return !a || harfAcik(y.menu.mainMenu, a.harf);
};

/** Ana menünün maddesi açık mı. harf: maddenin özgün harfi (gruplarda grubun harfi). */
export const menuMaddesiAcik = (y: KullaniciYetkisi, anaKey: string, harf: string | null | undefined): boolean => {
  if (y.yonetici) return true;
  if (!anaMenuAcik(y, anaKey)) return false;
  const a = ANA_MENULER[anaKey];
  if (!a?.alan || !harf) return true;
  const ozel = y.ozelMaddeler?.[`${anaKey}:${harf}`];
  if (ozel !== undefined) return ozel;
  const bag = BAGLI_MADDELER[anaKey]?.[harf];
  if (bag?.includes(":")) {
    const [digerAna, digerHarf] = bag.split(":");
    return menuMaddesiAcik(y, digerAna, digerHarf);
  }
  const h = bag ?? harf;
  if (MENU_HARFLERI.indexOf(h) < 0) return true;
  return harfAcik(y.menu[a.alan], h);
};

/** Menü adındaki harf: "A- Sarraf Fişi Kayıt" → "A", "Ö- Vezne İzleme" → "Ö" */
export const maddeHarfi = (ad: string | null | undefined): string | null => {
  const m = /^\s*([A-ZÇĞİÖŞÜ])\s*-/.exec(String(ad ?? ""));
  return m ? m[1] : null;
};

/**
 * Ekrandaki madde kutularından kolon değeri: işaretli harfler; menüde olmayan harfler (eski programın bizde bulunmayan
 * maddeleri) eski değerden korunur. Hepsi işaretliyse A–P (eski program da tam okur). Hiçbiri: "-" (eski program da
 * hiçbir harf bulmaz).
 */
export const harfListesiYaz = (eski: unknown, menuHarfleri: string[], secili: string[]): string => {
  const bizim = new Set(menuHarfleri.filter((h) => MENU_HARFLERI.includes(h)));
  const sec = new Set(secili.filter((h) => bizim.has(h)));
  const eskiL = harfListesi(eski);
  const harfler = [...MENU_HARFLERI].filter((h) => (bizim.has(h) ? sec.has(h) : eskiL === null || eskiL.has(h)));
  if (harfler.length === MENU_HARFLERI.length) return MENU_HARFLERI;
  return harfler.length ? harfler.join("") + KATI_ISARET : HIC_YETKI;
};

// ───────────────────────────── Gün sınırı, tarih ─────────────────────────────

/** "YYYY-MM-DD" (Türkiye saatiyle bugün ya da verilen an) */
export const trGunu = (an: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(an);

/** Herhangi bir tarih değerinin gün kısmı ("2026-10-15", "2026-10-15T17:09", Date) */
export const gunKismi = (v: unknown): string | null => {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : trGunu(v);
  const s = String(v).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s.slice(10))) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : trGunu(d);
};

/** Gösterim sınırının ilk günü ("YYYY-MM-DD"); sınır yoksa null. N gün = bugün dahil son N gün. */
export const gosterimBaslangici = (y: KullaniciYetkisi, bugun: string = trGunu()): string | null => {
  if (y.yonetici || !y.gosterimGunu) return null;
  const [Y, M, D] = bugun.split("-").map(Number);
  const t = new Date(Date.UTC(Y, M - 1, D - (y.gosterimGunu - 1)));
  return t.toISOString().slice(0, 10);
};

/** Kayıt tarihi gösterim sınırının içinde mi */
export const gosterimIcinde = (y: KullaniciYetkisi, kayitTarihi: unknown, bugun?: string): boolean => {
  const bas = gosterimBaslangici(y, bugun);
  if (!bas) return true;
  const g = gunKismi(kayitTarihi);
  return !g || g >= bas;
};

// ───────────────────────────── Kur yetkisi ─────────────────────────────

export interface GiseKuru {
  /** Fiş tipine göre esas kur (satışta satış, alışta alış kuru) */
  kur: number;
  alis?: number | null;
  satis?: number | null;
}

export interface KurDenetimi {
  /** Kayıt engeli (kur yetkisi / gişe aralığı) */
  hata: string | null;
  /** Gişe kurundan sapma (yüzde, işaretli) */
  sapma: number;
  /** Sapma uyarısı gösterilmeli mi (engel yoksa) */
  uyari: string | null;
  /** Sınırlandırılmış / yuvarlanmış kur değeri */
  sinirKur?: number;
}

const yuzde = (n: number) => n.toLocaleString("tr-TR", { maximumFractionDigits: 2 });

/**
 * "Gişe kuru dışında olabilir" işaretsizse kur gişe alış–satış aralığının dışına çıkamaz (Var yetkisinde de,
 * docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2). d6b2769dd bu kuralı silmişti; kullanıcı kararıyla (19.11.2026) engel değil,
 * aralığın sınırına çekme. Aralık dışındaysa sınır değeri, içindeyse (ya da kural işlemiyorsa) undefined döner.
 * pay: kayıt anındaki canlı kur güncellemesi için yüzde pay (yalnız sunucuda). (ortak alan denetimi 19.11.2026, #21)
 */
const giseAraligindaTut = (y: KullaniciYetkisi, gise: GiseKuru | null | undefined, kur: number, pay = 0, basamak = 4): number | undefined => {
  if (y.yonetici || y.giseKuruDisinda) return undefined;
  const alis = Number(gise?.alis) || 0;
  const satis = Number(gise?.satis) || 0;
  if (!(alis > 0) || !(satis > 0)) return undefined;
  const min = Math.min(alis, satis);
  const max = Math.max(alis, satis);
  if (kur < min * (1 - pay / 100) - 1e-9) return Number(min.toFixed(basamak));
  if (kur > max * (1 + pay / 100) + 1e-9) return Number(max.toFixed(basamak));
  return undefined;
};

/**
 * Girilen kur, kullanıcının kur yetkisine ve gişe kuruna göre geçerli mi. Gişe kuru bilinmiyorsa denetlenmez.
 * pay: sunucuda, ekranın yüklediği kur ile kayıt anındaki kur arasındaki canlı güncelleme farkı için yüzde pay.
 */
export const kurDenetle = (y: KullaniciYetkisi, gise: GiseKuru | null | undefined, girilen: number, etiket = "Kur", pay = 0): KurDenetimi => {
  const ref = Number(gise?.kur) || 0;
  const k = Number(girilen) || 0;
  if (!(ref > 0) || !(k > 0)) return { hata: null, sapma: 0, uyari: null };
  const sapma = ((k - ref) / ref) * 100;
  const fark = Math.abs(sapma) > 1e-9;
  if (!fark) return { hata: null, sapma, uyari: null };

  // 1. Yok: Kuru değiştiremez. Fark canlı kur payı içindeyse (ekranın yüklediği kur, kayıt anına kadar kur kaynağı gişe kurunu
  // güncellemiş olabilir) kura dokunulmaz; dışındaysa gişe kuruna çekilir. Pay yok sayılınca "Yok" yetkili kasiyerin hemen her
  // fişinde sunucu kuru değiştiriyordu. (ortak alan denetimi 19.11.2026, #6)
  if (y.kurYetkisi === "Yok") {
    if (Math.abs(sapma) <= pay + 1e-9) return { hata: null, sapma: 0, uyari: null };
    return { hata: null, sinirKur: ref, sapma: 0, uyari: null };
  }

  // 2. Var: İstediğini yazar; "Gişe kuru dışında olabilir" işaretsizse gişe alış–satış aralığına çekilir (#21)
  if (y.kurYetkisi === "Var") {
    const sinirKur = giseAraligindaTut(y, gise, k, pay);
    if (sinirKur !== undefined) return { hata: null, sinirKur, sapma, uyari: null };
    return { hata: null, sapma, uyari: y.sapmaUyarisiYok ? null : `${etiket} gişe kurundan %${yuzde(sapma)} farklı (gişe ${ref}).` };
  }

  // 3. Esnek: Yalnızca alış ile satış kuru arasında değerler yazabilir (aralık dışındaysa sınıra yuvarla)
  if (y.kurYetkisi === "Esnek") {
    const alis = Number(gise?.alis) || 0;
    const satis = Number(gise?.satis) || 0;
    const minKur = Math.min(alis > 0 ? alis : ref, satis > 0 ? satis : ref);
    const maxKur = Math.max(alis > 0 ? alis : ref, satis > 0 ? satis : ref);
    if (minKur > 0 && maxKur > 0) {
      const alt = minKur * (1 - pay / 100);
      const ust = maxKur * (1 + pay / 100);
      if (k < alt - 1e-9) {
        return {
          hata: null,
          sinirKur: Number(minKur.toFixed(4)),
          sapma,
          uyari: null,
        };
      }
      if (k > ust + 1e-9) {
        return {
          hata: null,
          sinirKur: Number(maxKur.toFixed(4)),
          sapma,
          uyari: null,
        };
      }
    }
    return { hata: null, sapma, uyari: y.sapmaUyarisiYok ? null : `${etiket} gişe kurundan %${yuzde(sapma)} farklı (gişe ${ref}).` };
  }

  // 4. Yüzde: Kuru maksimum bu yüzde kadar değiştirebilir (örn: yüzde 1, kur 100 ise 99–101). Aralık dışındaysa o sınıra yuvarlar.
  if (y.kurYetkisi === "Yüzde" || y.kurYetkisi === "Limitli") {
    let sinirKur: number | undefined;
    if (Math.abs(sapma) > y.kurTolerans + pay + 1e-9) {
      const alt = parseFloat((ref * (1 - y.kurTolerans / 100)).toFixed(4));
      const ust = parseFloat((ref * (1 + y.kurTolerans / 100)).toFixed(4));
      // Kullanıcı talebi: Bu uyarıyı vermesin, direk yuvarlasın o değere
      sinirKur = k < alt ? alt : ust;
    }
    // Tolerans içindeki (ya da toleransa çekilen) kur gişe alış–satış aralığını da aşamaz (işaretsizse) (#21)
    const araliktaki = giseAraligindaTut(y, gise, sinirKur ?? k, pay);
    if (araliktaki !== undefined) sinirKur = araliktaki;
    if (sinirKur !== undefined) return { hata: null, sinirKur, sapma, uyari: null };
    return { hata: null, sapma, uyari: y.sapmaUyarisiYok ? null : `${etiket} gişe kurundan %${yuzde(sapma)} farklı (gişe ${ref}).` };
  }

  return { hata: null, sapma, uyari: null };
};

/**
 * Kullanıcı yetkisine göre girilen kur değerini denetler ve sınırlandırır (clamp):
 * - "Yok": gişe kurunu döner (değiştirilemez)
 * - "Var": girilen değeri olduğu gibi döner (serbest)
 * - "Esnek": [min(alis, satis), max(alis, satis)] aralığı dışındaysa sınıra çeker
 * - "Yüzde": Gişe kuru ± tolerans% aralığı dışındaysa sınıra çeker (örn: %1, ref 100 => 102 yazarsa 101, 50 yazarsa 99)
 * - Var / Yüzde: "Gişe kuru dışında olabilir" işaretsizse ayrıca gişe alış–satış aralığına çeker (#21)
 */
export const kurDegeriniSinirla = (
  y: KullaniciYetkisi,
  gise: GiseKuru | null | undefined,
  girilen: number,
  basamak = 4
): { kur: number; degisti: boolean; mesaj?: string } => {
  const k = Number(girilen) || 0;
  if (k <= 0) return { kur: k, degisti: false };

  // 1. Yok: Kuru değiştiremez
  if (y.kurYetkisi === "Yok") {
    const ref = Number(gise?.kur) || k;
    return {
      kur: ref,
      degisti: Math.abs(ref - k) > 1e-9,
      mesaj: "Kur değiştirme yetkiniz yok.",
    };
  }

  // 2. Var: İstediğini yazar; "Gişe kuru dışında olabilir" işaretsizse gişe alış–satış aralığına çekilir
  // (kurDenetle ile aynı kural; ekran girişte çeker) (ortak alan denetimi 19.11.2026, #21)
  if (y.kurYetkisi === "Var") {
    const aralik = giseAraligindaTut(y, gise, k, 0, basamak);
    if (aralik !== undefined) return { kur: aralik, degisti: true, mesaj: `Kur gişe alış–satış aralığının dışında olamaz; ${aralik} değerine getirildi.` };
    return { kur: k, degisti: false };
  }

  // 3. Esnek: Yalnızca alış–satış kuru arasında değerler yazabilir
  if (y.kurYetkisi === "Esnek") {
    const alis = Number(gise?.alis) || 0;
    const satis = Number(gise?.satis) || 0;
    const ref = Number(gise?.kur) || 0;
    const minKur = Math.min(alis > 0 ? alis : (ref > 0 ? ref : 0), satis > 0 ? satis : (ref > 0 ? ref : 0));
    const maxKur = Math.max(alis > 0 ? alis : (ref > 0 ? ref : 0), satis > 0 ? satis : (ref > 0 ? ref : 0));

    if (minKur > 0 && maxKur > 0) {
      if (k < minKur) {
        return {
          kur: Number(minKur.toFixed(basamak)),
          degisti: true,
          mesaj: `Esnek kur aralığı (${minKur} - ${maxKur}). Kur alt sınıra getirildi.`,
        };
      }
      if (k > maxKur) {
        return {
          kur: Number(maxKur.toFixed(basamak)),
          degisti: true,
          mesaj: `Esnek kur aralığı (${minKur} - ${maxKur}). Kur üst sınıra getirildi.`,
        };
      }
    }
    return { kur: k, degisti: false };
  }

  // 4. Yüzde: Gişe kurundan en çok tolerans % kadar farklı olabilir
  if (y.kurYetkisi === "Yüzde" || y.kurYetkisi === "Limitli") {
    const ref = Number(gise?.kur) || Number(gise?.alis) || Number(gise?.satis) || 0;
    const tolerans = Number(y.kurTolerans) || 0;
    let sonuc: { kur: number; degisti: boolean; mesaj?: string } = { kur: k, degisti: false };
    if (ref > 0 && tolerans > 0) {
      const alt = Number((ref * (1 - tolerans / 100)).toFixed(basamak));
      const ust = Number((ref * (1 + tolerans / 100)).toFixed(basamak));
      if (k < alt) {
        sonuc = {
          kur: alt,
          degisti: true,
          mesaj: `Kur %${tolerans} toleransının altında. Alt sınıra (${alt}) getirildi.`,
        };
      } else if (k > ust) {
        sonuc = {
          kur: ust,
          degisti: true,
          mesaj: `Kur %${tolerans} toleransının üzerinde. Üst sınıra (${ust}) getirildi.`,
        };
      }
    }
    // Toleransın içindeki kur da gişe alış–satış aralığını aşamaz (işaretsizse) (ortak alan denetimi 19.11.2026, #21)
    const aralik = giseAraligindaTut(y, gise, sonuc.kur, 0, basamak);
    if (aralik !== undefined) return { kur: aralik, degisti: true, mesaj: `Kur gişe alış–satış aralığının dışında olamaz; ${aralik} değerine getirildi.` };
    return sonuc;
  }

  return { kur: k, degisti: false };
};

/** Kur alanı ekranda değiştirilebilir mi */
export const kurDegistirilebilir = (y: KullaniciYetkisi): boolean => y.kurYetkisi !== "Yok";

// ───────────────────────────── Milyem yetkisi ─────────────────────────────

export interface MilyemDenetimi {
  /** Kayıt engeli (milyem yetkisi / tolerans aralığı) */
  hata: string | null;
  /** Referans milyemden sapma (yüzde, işaretli) */
  sapma: number;
  /** Sapma uyarısı */
  uyari: string | null;
}

/**
 * Girilen milyem, kullanıcının milyem yetkisine ve ürünün referans milyemine göre geçerli mi.
 */
export const milyemDenetle = (
  y: KullaniciYetkisi,
  refMilyem: number | null | undefined,
  girilen: number,
  etiket = "Milyem",
  pay = 0
): MilyemDenetimi => {
  const ref = Number(refMilyem) || 0;
  const m = Number(girilen) || 0;
  if (!(ref > 0) || !(m > 0)) return { hata: null, sapma: 0, uyari: null };
  // Birim farkı sapma sayılmaz: kayıtlı fiş milyemi binde (930), ürün tanımı ondalık (0,93) gelir; ikisi de orana çevrilip karşılaştırılır.
  // Önceden açılan eski fiş, milyemi değişmediği hâlde "milyem değiştirme yetkiniz yok" diye kaydedilemiyordu (ortak alan denetimi 20.11.2026)
  const oran = (v: number) => (v > 1 ? (v <= 100 ? v / 100 : v / 1000) : v);
  const sapma = ((oran(m) - oran(ref)) / oran(ref)) * 100;
  const fark = Math.abs(sapma) > 1e-9;
  if (!fark) return { hata: null, sapma, uyari: null };

  // 1. Yok: Milyemi değiştiremez
  if (y.milyemYetkisi === "Yok") {
    if (Math.abs(sapma) > pay + 1e-9) {
      return { hata: `${etiket} değiştirme yetkiniz yok (tanımlı milyem: ${ref}).`, sapma, uyari: null };
    }
    return { hata: null, sapma: 0, uyari: null };
  }

  // 2. Var: İstediğini yazar
  if (y.milyemYetkisi === "Var") {
    return { hata: null, sapma, uyari: null };
  }

  // 3. Yüzde: Milyemi maksimum bu yüzde kadar değiştirebilir (örn: yüzde 5, milyem 0.995 ise)
  if (y.milyemYetkisi === "Yüzde" || (y.milyemYetkisi as any) === "Limitli") {
    if (Math.abs(sapma) > y.milyemTolerans + pay + 1e-9) {
      const alt = parseFloat((ref * (1 - y.milyemTolerans / 100)).toFixed(5));
      const ust = parseFloat((ref * (1 + y.milyemTolerans / 100)).toFixed(5));
      return {
        hata: `${etiket} tanımlı milyemden en çok %${yuzde(y.milyemTolerans)} farklı olabilir (İzin verilen aralık: ${alt} – ${ust}, tanımlı: ${ref}, girilen: ${m}).`,
        sapma,
        uyari: null,
      };
    }
    return { hata: null, sapma, uyari: null };
  }

  return { hata: null, sapma, uyari: null };
};

/**
 * Kullanıcı yetkisine göre girilen milyem değerini denetler ve sınırlandırır (clamp):
 * - "Yok": referans milyemi döner (değiştirilemez)
 * - "Var": girilen değeri olduğu gibi döner (serbest)
 * - "Yüzde": Tanımlı milyem ± tolerans% aralığı dışındaysa sınıra çeker
 */
export const milyemDegeriniSinirla = (
  y: KullaniciYetkisi,
  refMilyem: number | null | undefined,
  girilen: number,
  basamak = 5
): { milyem: number; degisti: boolean; mesaj?: string } => {
  const m = Number(girilen) || 0;
  if (m <= 0) return { milyem: m, degisti: false };

  // 1. Yok: Milyem değiştirilemez
  if (y.milyemYetkisi === "Yok") {
    const ref = Number(refMilyem) || m;
    return {
      milyem: ref,
      degisti: Math.abs(ref - m) > 1e-9,
      mesaj: "Milyem değiştirme yetkiniz yok.",
    };
  }

  // 2. Var: İstediğini yazar
  if (y.milyemYetkisi === "Var") {
    return { milyem: m, degisti: false };
  }

  // 3. Yüzde: Tanımlı milyemden en çok tolerans % kadar farklı olabilir
  if (y.milyemYetkisi === "Yüzde" || (y.milyemYetkisi as any) === "Limitli") {
    const ref = sayi(refMilyem);
    const tolerans = Math.max(0, sayi(y.milyemTolerans));
    if (ref > 0 && tolerans >= 0) {
      const alt = Number((ref * (1 - tolerans / 100)).toFixed(basamak));
      const ust = Number((ref * (1 + tolerans / 100)).toFixed(basamak));
      if (m < alt) {
        return {
          milyem: alt,
          degisti: true,
          mesaj: `Milyem %${tolerans} toleransının altında. Alt sınıra (${alt}) getirildi.`,
        };
      }
      if (m > ust) {
        return {
          milyem: ust,
          degisti: true,
          mesaj: `Milyem %${tolerans} toleransının üzerinde. Üst sınıra (${ust}) getirildi.`,
        };
      }
    }
    return { milyem: m, degisti: false };
  }

  return { milyem: m, degisti: false };
};

/** Milyem alanı ekranda değiştirilebilir mi */
export const milyemDegistirilebilir = (y: KullaniciYetkisi): boolean => y.milyemYetkisi !== "Yok";

// ───────────────────────────── Yetki kutusuna bağlı sayfalar / raporlar ─────────────────────────────

type YetkiKutusu = "cariBakiye" | "acikVadeli" | "supheliIslem" | "calismaAlani";

/** Menü harfine ek olarak bir yetki kutusu isteyen sayfalar (adres, baştaki "/" olmadan) */
export const SAYFA_YETKI_KUTULARI: Record<string, YetkiKutusu> = {
  "raporlar/cari-ekstre": "cariBakiye",
  "raporlar/cari-bakiye": "cariBakiye",
  "raporlar/pos-ekstre": "cariBakiye",
  "raporlar/cari-hareket-listesi": "cariBakiye",
  "raporlar/vadeli-islem-listesi": "acikVadeli",
  "raporlar/masak-supheli": "supheliIslem",
  "raporlar/masak-fis-kontrol": "supheliIslem",
  "ayarlar/devir-islemi": "calismaAlani",
  "ayarlar/servis-islemleri": "calismaAlani",
};

/** Aynı kural rapor koduyla (sunucu) */
export const RAPOR_YETKI_KUTULARI: Record<string, YetkiKutusu> = {
  CAREKS1: "cariBakiye",
  CARBAK1: "cariBakiye",
  POSEKS1: "cariBakiye",
  CARHAR1: "cariBakiye",
  VADISL1: "acikVadeli",
  MSKSUP1: "supheliIslem",
  MSKKON1: "supheliIslem",
};

export const YETKI_KUTUSU_ADI: Record<YetkiKutusu, string> = {
  cariBakiye: "Cari bakiye görebilir",
  acikVadeli: "Açık vadeli işlemleri görebilir",
  supheliIslem: "Şüpheli işlemler yetkilisi",
  calismaAlani: "Çalışma alanı işlemleri yetkisi",
};

/** Sayfa (adres) yetki kutusunun izin verdiği bir sayfa mı */
export const sayfaKutusuAcik = (y: KullaniciYetkisi, yol: string): boolean => {
  const k = SAYFA_YETKI_KUTULARI[String(yol).replace(/^\/+|\/+$/g, "").toLowerCase()];
  return !k || y.yonetici || !!y[k];
};

// ───────────────────────────── Gişe kuru (kur tablosu) ─────────────────────────────

/** Anlık Fiyat Listesi satırı (kur tablosu TUR 0; boş alanlar günlük listeden dolar) */
export interface KurSatiri {
  paraId?: number;
  kod?: string | null;
  ad?: string | null;
  urunTipi?: number | null;
  efektifAlis?: number | null;
  efektifSatis?: number | null;
  dovizAlis?: number | null;
  dovizSatis?: number | null;
}

const pozitifKur = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * Döviz fişi gişe kuru (DovizFisiPage resolveCurrencyRate ile aynı): kurTuru 0 efektif, 1 döviz; tip 0 alış, 1 satış.
 * Seçilen türde değer yoksa öbür tür. Aralık (alış–satış) aynı türden.
 */
export const dovizGiseKuru = (k: KurSatiri | null | undefined, tip: number, kurTuru: number): GiseKuru | null => {
  if (!k) return null;
  const ea = pozitifKur(k.efektifAlis), es = pozitifKur(k.efektifSatis), da = pozitifKur(k.dovizAlis), ds = pozitifKur(k.dovizSatis);
  const efektif = Number(kurTuru) === 0;
  const alis = efektif ? ea || da : da || ea;
  const satis = efektif ? es || ds : ds || es;
  const kur = Number(tip) === 0 ? alis : satis;
  return kur > 0 ? { kur, alis: alis || null, satis: satis || null } : null;
};

const buyuk = (s: unknown) => String(s ?? "").toLocaleUpperCase("tr-TR").trim();
const HAS_KODLARI = ["HAS", "ALTIN", "HAS ALTIN", "HASALTIN"];
// GMS: Hızlı Satış'ın gümüş kodu (hizliSatisHesap) — Hızlı Satış Sarraf satırları da bu uçtan kaydedilir
const GUMUS_KODLARI = ["GUMUS", "GÜMÜŞ", "HAS GÜMÜŞ", "HAS GUMUS", "GMS"];

/**
 * Sarraf satırı gişe kuru (SarrafFisiPage getKurForProduct ile aynı):
 * Altın ve gümüş satırlarında kur her zaman fişteki Has Kuru'dur (asla ürünün adet/satış fiyatı tablosundaki kuru alınmaz);
 * fişte Has Kuru yoksa kur listesindeki HAS. Döviz veya Ziynet ise ürünün kendi kur satırı kullanılır.
 * Gümüş: ön yüz gümüşü de başlık Has Kuru ile fiyatlayıp gönderiyor (f7cd89c62); sunucu gümüş has kurunu gişe sayınca her
 * gümüş satırının kurunu sessizce değiştiriyordu. Aynı uca kaydeden Hızlı Satış ise gümüşü gümüş kuruyla (GMS) fiyatlar
 * (hizliSatisHesap urunKuru): girilen kur (girilen) gümüş kuruna Has Kuru'ndan yakınsa o kurla denetlenir — yoksa Hızlı Satış'ın
 * gümüş satırı altın kuruna çekilirdi. (ortak alan denetimi 19.11.2026, #34)
 * Fişin başlık kuru tek değerdir, gişe alış–satış aralığı değildir: o yolda alis/satis boş döner ("Gişe kuru dışında olabilir"
 * kuralı başlık kurundan alınan satıra uygulanmaz; Esnek / Yüzde yine başlık kurunu esas alır). (#21)
 * Ziynet: Kullanıcı Tanımları'ndaki "Altın hesaplama şekli" (yusuf, göç 035) Has Kuru ise Sarraf fişi ziynet satırını ve ödeme
 * satırını has kuruyla (adet × has katsayısı × has kuru), Ürün Kuru ise ürünün kendi kuruyla fiyatlar; Hızlı Satış ve e-Banka
 * ziynet satırını kendi kuruyla gönderir. Yalnız kendi kuru denetlenince "Yok" yetkili kasiyerin has kurlu ziynet satırı çeyrek
 * fiyatına çekilip tutarı katsayı oranında şişiyordu: girilen kur Has Kuru'na kendi kurundan yakınsa has kuruyla denetlenir
 * (gümüşteki gibi). Adından ziynet olan kart (türü boş / Döviz) ön yüzdeki gibi ziynet sayılır. (Yusuf commit denetimi 23.11.2026)
 */
export const sarrafGiseKuru = (
  kurlar: KurSatiri[],
  urun: KurSatiri | null | undefined,
  tip: number,
  fiHasKuru?: number,
  fiGumusKuru?: number,
  girilen?: number
): GiseKuru | null => {
  if (!urun) return null;
  const kod = buyuk(urun.kod);
  if (kod === "TL" || kod === "TRY" || kod === "TRL") return null;
  const satir = (k: KurSatiri | undefined): GiseKuru | null => {
    if (!k) return null;
    const alis = pozitifKur(k.efektifAlis) || pozitifKur(k.dovizAlis);
    const satis = pozitifKur(k.efektifSatis) || pozitifKur(k.dovizSatis);
    const kur = Number(tip) === 0 ? alis : satis;
    return kur > 0 ? { kur, alis: alis || null, satis: satis || null } : null;
  };

  const urunTipi = Number(urun.urunTipi);
  const gumus = urunTipi === 2 || kod.includes("GUMUS") || kod.includes("GÜMÜŞ") || buyuk(urun.ad).includes("GÜMÜŞ");
  const isZiynet = urunTipi === 3 || (urunTipi !== 1 && urunTipi !== 2 && !gumus && ziynetAdiMi(urun.kod, urun.ad));
  const isPara = urunTipi === 0 && !isZiynet;

  // Altın (urunTipi === 1 veya ziynet/döviz harici) ve gümüş:
  // Sarraf fişinde altın ve gümüş kalemleri her zaman Has Kuru ile işlem görür! (#34)
  const isAltin = urunTipi === 1 || (!isZiynet && !isPara && !gumus);
  if (isAltin || gumus) {
    const has = fiHasKuru && fiHasKuru > 0
      ? { kur: fiHasKuru, alis: null, satis: null }
      : satir(kurlar.find((k) => HAS_KODLARI.includes(buyuk(k.kod))));
    if (!gumus) return has;
    const gumusKuru = fiGumusKuru && fiGumusKuru > 0
      ? { kur: fiGumusKuru, alis: null, satis: null }
      : satir(kurlar.find((k) => GUMUS_KODLARI.includes(buyuk(k.kod))));
    const k = Number(girilen) || 0;
    if (gumusKuru && (!has || (k > 0 && Math.abs(k - gumusKuru.kur) < Math.abs(k - has.kur)))) return gumusKuru;
    return has;
  }

  // Ziynet veya Döviz ise ürünün anlık fiyat listesindeki kendi kuru denetlenir
  const kendi = satir(kurlar.find((k) => (urun.paraId && k.paraId === urun.paraId) || (kod && buyuk(k.kod) === kod)));
  if (isZiynet && kendi) {
    // Has Kuru ile fiyatlanan ziynet (Altın hesaplama şekli: Has Kuru): girilen kur has kuruna yakınsa has kuruyla denetlenir
    const has = fiHasKuru && fiHasKuru > 0
      ? { kur: fiHasKuru, alis: null, satis: null }
      : satir(kurlar.find((k) => HAS_KODLARI.includes(buyuk(k.kod))));
    const k = Number(girilen) || 0;
    if (has && k > 0 && Math.abs(k - has.kur) < Math.abs(k - kendi.kur)) return has;
  }
  if (kendi) return kendi;

  return null;
};

/** Döviz kodları: adından ziynet aranmaz */
const DOVIZ_KODLARI_ZIYNET_DISI = ["TL", "TRY", "TRL", "USD", "EUR", "GBP", "CHF", "AUD", "CAD", "JPY", "SAR", "AED", "RUB", "KWD", "NOK", "DKK", "SEK"];
const ZIYNET_KELIMELERI = [
  "ÇEYREK", "CEYREK", "YARIM", "TAM ALTIN", "TAMALTIN", "TAM_ALTIN",
  "ATA ALTIN", "ATA_ALTIN", "ATALIRA", "ATA LİRA", "ATA LIRA", "ATACEYREK", "ATA ÇEYREK", "ATA YARIM", "ATAYARIM",
  "CUMHURİYET", "CUMHURIYET", "GREMSE", "KRAMSE", "ZİYNET", "ZIYNET", "SARRAFİYE", "SARRAFIYE",
  "REŞAT", "RESAT", "HAMİT", "HAMIT", "AZİZ", "AZIZ", "BEŞLİ", "BESLI", "İKİBUÇUK", "IKIBUCUK", "2.5 ALTIN", "2,5 ALTIN",
];
const ZIYNET_KODLARI = ["CEYREK", "ÇEYREK", "YARIM", "TAM", "ATA", "GREMSE", "ZIYNET", "BESLI", "BEŞLİ", "CUMHURIYET", "RESAT", "REŞAT"];

/**
 * Türü Altın / Gümüş / Ziynet olarak tanımlanmamış kartın adından / kodundan ziynet mi (SarrafFisiPage isZiynetProduct'ın
 * kod–ad kuralı): döviz kodu, gümüş, külçe, hurda, bilezik ve has altın ziynet değildir.
 */
export const ziynetAdiMi = (kodHam: unknown, adHam: unknown): boolean => {
  const k = String(kodHam ?? "").trim().toUpperCase();
  const n = String(adHam ?? "").trim().toUpperCase();
  if (DOVIZ_KODLARI_ZIYNET_DISI.includes(k)) return false;
  const ikisi = (w: string) => k.includes(w) || n.includes(w);
  if (["GUMUS", "GÜMÜŞ", "KULCE", "KÜLÇE", "HURDA", "BILEZIK", "BİLEZİK", "HAS ALTIN"].some(ikisi)) return false;
  if (k === "24" || k === "HAS" || k === "24AYAR") return false;
  return ZIYNET_KELIMELERI.some(ikisi)
    || ZIYNET_KODLARI.some((c) => k === c || k.startsWith(c + "_") || k.endsWith("_" + c))
    || ["ÇEY", "CEY", "YAR", "ATA", "GRE", "ZIY", "CUMH"].some((p) => k.startsWith(p));
};

// ───────────────────────────── Cari dekont çapraz kur kontrolü ─────────────────────────────

export interface DekontSatiri {
  /** 1 sol taraf, 0 sağ taraf (CariEmanetDekontPage) */
  tip?: number | null;
  paraId?: number | null;
  meblag?: number | string | null;
  kur?: number | string | null;
}

/**
 * Farklı dövizli (çapraz) emanet dekontta iki tarafın karşılığı (miktar × satır kuru) firma toleransı içinde eşit olmalı;
 * "Cari dekontta çapraz kur kontrolü yok" işaretli kullanıcıda ve has mutabakatında (kurCinsi 1) denetlenmez.
 * Hata metni ya da null döner.
 */
export const caprazKurDenetle = (y: KullaniciYetkisi, satirlar: DekontSatiri[], kurCinsi: unknown, tolerans: number): string | null => {
  if (y.yonetici || y.caprazKurKontroluYok || Number(kurCinsi) === 1) return null;
  const say = (v: unknown) => {
    const n = Number(String(v ?? "").replace(",", "."));
    return Number.isFinite(n) ? n : 0;
  };
  const dolu = (satirlar || []).filter((s) => say(s.meblag) > 0);
  const sol = dolu.filter((s) => Number(s.tip) === 1);
  const sag = dolu.filter((s) => Number(s.tip) !== 1);
  if (!sol.length || !sag.length) return null;
  const paralar = (l: DekontSatiri[]) => [...new Set(l.map((s) => Number(s.paraId)))].sort().join(",");
  if (paralar(sol) === paralar(sag)) return null;
  const toplam = (l: DekontSatiri[]) => l.reduce((a, s) => a + say(s.meblag) * (say(s.kur) || 1), 0);
  const fark = Math.abs(toplam(sol) - toplam(sag));
  const sinir = Math.max(Number(tolerans) || 0, 0.01);
  if (fark <= sinir + 1e-9) return null;
  return `Çapraz kur kontrolü: iki tarafın karşılığı eşit değil (fark ${fark.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}, tolerans ${sinir.toLocaleString("tr-TR", { maximumFractionDigits: 2 })}).`;
};

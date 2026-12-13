import { Request, Response, NextFunction } from "express";
import { ApiError } from "../../utils/ApiError.js";
import { posAkisiYenidenKayit } from "./fisYetkileri.js";
import { kullaniciYetkisi } from "./kullaniciYetkisi.js";
import { KullaniciYetkisi, RAPOR_YETKI_KUTULARI, YETKI_KUTUSU_ADI, anaMenuAcik, menuMaddesiAcik } from "./kullaniciYetkiKural.js";

/**
 * Sunucuda menü yetkisi (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.1). Sunucu ön yüzün menü tanımını (DashboardRoute)
 * okuyamadığı için maddeler burada [ana menü, özgün harf] olarak yazılıdır; harf null = yalnız ana menü harfi.
 * DashboardRoute'ta madde eklenip harfler kayarsa burası da güncellenmeli — tmp/yetki-test/menu_katalog_test.mts denetler.
 */
export type Madde = [anaKey: string, harf: string | null];

/** Rapor kodu → raporun menüdeki maddeleri (menüde olmayan kod kısıtlanmaz) */
export const RAPOR_MADDELERI: Record<string, Madde[]> = {
  VEZHAR1: [["vezne", "I"]],
  VEZHAS1: [["vezne", "J"]],
  VEZALT1: [["vezne", "K"]],
  VEZANL1: [["vezne", "M"]],
  VEZBAK1: [["vezne", "N"]],
  KURKON2: [["vezne", "P"]],
  KURKON1: [["vezne", "Q"]],
  KASDEF1: [["kasa", "E"]],
  KASHAR1: [["kasa", "F"]],
  HESEKS1: [["kasa", "G"]],
  HESBAK1: [["kasa", "H"]],
  CAREKS1: [["cari", "J"]],
  CARBAK1: [["cari", "K"]],
  // Cari menüsü: L- Vadeli İşlem Listesi (POS Ekstresi menüden kalktı; menüde olmayan kod kısıtlanmaz) — Y12
  VADISL1: [["cari", "L"]],
  CARHAR1: [["cari", "G"]],
  CARKRT1: [["cari", "H"]],
  FIRSON1: [["yonetici", "J"]],
  FIRVAR1: [["yonetici", "K"]],
  KARZAR1: [["yonetici", "L"]],
  LONSHO1: [["yonetici", "M"]],
  ALTISC1: [["raporlar", "A"]],
  FISLIS1: [["raporlar", "B"]],
  GUNFIS1: [["raporlar", "C"]],
  ISTKMV1: [["raporlar", "D"]],
  ISTRAP1: [["raporlar", "E"]],
  KARLIL1: [["raporlar", "F"]],
  PERDEG1: [["raporlar", "G"]],
  VERNUM1: [["raporlar", "H"]],
  VERKOM1: [["raporlar", "I"]],
  // MASAK grubu Raporlar menüsünde K (önüne rapor eklendi; menüyle aynı olmalı) — Y12
  KNSKLOG1: [["raporlar", "K"]],
  MSKMES1: [["raporlar", "K"]],
  MSKSEK1: [["raporlar", "K"]],
  MSKSUP1: [["raporlar", "K"]],
  MSKKON1: [["raporlar", "K"]],
  MSKYAS1: [["raporlar", "K"]],
  MSKYUK1: [["raporlar", "K"]],
  // İptal Edilen Fişler MASAK'tan sonra L (raporMenu `sonda`; mevcut harfler kaymaz)
  IPTFIS1: [["raporlar", "L"]],
  BALURE1: [["etiket", null]],
  BALSAT1: [["etiket", null]],
  BALSTK1: [["etiket", null]],
};

/** Fiş türü → yeni kaydı açan maddeler ve düzeltme/silme maddeleri */
export const KAYIT_MADDELERI: Record<string, { kayit: Madde[]; duzeltme: Madde[] }> = {
  sarraf: { kayit: [["vezne", "A"], ["yonetici", "D"]], duzeltme: [["vezne", "B"]] },
  doviz: { kayit: [["vezne", "E"], ["yonetici", "E"]], duzeltme: [["vezne", "F"]] },
  perakende: { kayit: [["vezne", "C"], ["perakende", null], ["yonetici", "F"]], duzeltme: [["vezne", "D"], ["perakende", null]] },
  // Restorant (R1): stok / sayım / fire / iade ekranları Restorant menüsünde de var — yalnız Restorant lisanslı firmada Ticari menüsü yok
  ticari: { kayit: [["ticari", null], ["adisyon", null]], duzeltme: [["ticari", null], ["adisyon", null]] },
  vezneTransferi: { kayit: [["vezne", "G"]], duzeltme: [["vezne", "H"]] },
  kasaHareket: { kayit: [["kasa", "C"]], duzeltme: [["kasa", "D"]] },
  kasaHesap: { kayit: [["kasa", "A"]], duzeltme: [["kasa", "B"]] },
  cariHareket: { kayit: [["cari", "C"], ["yonetici", "H"]], duzeltme: [["cari", "D"]] },
  cariDekont: { kayit: [["cari", "E"]], duzeltme: [["cari", "F"]] },
  cariKart: { kayit: [["cari", "A"]], duzeltme: [["cari", "B"]] },
  bankaHareket: { kayit: [["banka", null], ["yonetici", "G"]], duzeltme: [["banka", null], ["yonetici", "G"]] },
};

const birAcik = (y: KullaniciYetkisi, maddeler: Madde[]) => maddeler.some(([a, h]) => menuMaddesiAcik(y, a, h));

/** Rapor kodu kullanıcıya açık mı (menü harfi + yetki kutusu) */
export const raporAcik = (y: KullaniciYetkisi, kod: string): { acik: boolean; mesaj?: string } => {
  if (y.yonetici) return { acik: true };
  const k = String(kod || "").toUpperCase();
  const maddeler = RAPOR_MADDELERI[k];
  if (maddeler && !birAcik(y, maddeler)) return { acik: false, mesaj: "Bu rapora menü yetkiniz yok." };
  const kutu = RAPOR_YETKI_KUTULARI[k];
  if (kutu && !y[kutu]) return { acik: false, mesaj: `Bu rapor için "${YETKI_KUTUSU_ADI[kutu]}" yetkisi gerekir.` };
  return { acik: true };
};

/** /rapor/:kod uçları için kapı */
export const raporYetkisi = (req: Request, _res: Response, next: NextFunction) => {
  kullaniciYetkisi(req)
    .then((y) => {
      const s = raporAcik(y, String(req.params.kod || ""));
      next(s.acik ? undefined : ApiError.forbidden(s.mesaj || "Bu rapora yetkiniz yok."));
    })
    .catch(next);
};

/**
 * Fiş kayıt / silme kapısı: yeni kayıtta kayıt maddelerinden, düzeltme ve silmede düzeltme maddelerinden biri
 * kullanıcının menü yetkisinde açık olmalı. duzeltmeMi: isteğin mevcut kaydı değiştirdiğini söyler.
 */
export const kayitYetkisi = (tur: keyof typeof KAYIT_MADDELERI, duzeltmeMi: (req: Request) => boolean) =>
  (req: Request, _res: Response, next: NextFunction) => {
    kullaniciYetkisi(req)
      .then((y) => {
        const m = KAYIT_MADDELERI[tur];
        const duzeltme = req.method === "DELETE" || duzeltmeMi(req);
        const ok = y.yonetici || birAcik(y, duzeltme ? m.duzeltme : m.kayit);
        next(ok ? undefined : ApiError.forbidden(duzeltme ? "Bu fişi düzeltme / silme yetkiniz yok." : "Bu fişi kaydetme yetkiniz yok."));
      })
      .catch(next);
  };

/** Hızlı Satış ekranından gelen sarraf kaydı (`POST /sarraf-fis?hizli=sarraf`) */
export const hizliSarrafIstegiMi = (req: Request): boolean => String((req.query as any)?.hizli || "") === "sarraf";

/**
 * Sarraf fişi kayıt kapısı: kayitYetkisi("sarraf") ile aynı; ayrıca Hızlı Satış (Sarraf) maddesi (vezne R) açık kullanıcı Hızlı
 * Satış'tan sarraf fişi keser — Sarraf Fişi Kayıt kapalı olsa da (docs/SARRAF_GERI_BILDIRIM_1312.md K4). Düzeltme yalnız POS
 * tahsilatından sonra kendi az önce kestiği POS ödemeli fişin yeniden yazılmasıdır (posAkisiYenidenKayit, 30 dk).
 */
export const sarrafKayitYetkisi = (req: Request, _res: Response, next: NextFunction) => {
  kullaniciYetkisi(req)
    .then(async (y) => {
      const m = KAYIT_MADDELERI.sarraf;
      const fisId = Number((req.body || {}).sarrafFisiId) || 0;
      const duzeltme = fisId > 0;
      if (y.yonetici || birAcik(y, duzeltme ? m.duzeltme : m.kayit)) return next();
      if (hizliSarrafIstegiMi(req) && menuMaddesiAcik(y, "vezne", "R") && (!duzeltme || (await posAkisiYenidenKayit(req, "sarraf", fisId)))) return next();
      next(ApiError.forbidden(duzeltme ? "Bu fişi düzeltme / silme yetkiniz yok." : "Bu fişi kaydetme yetkiniz yok."));
    })
    .catch(next);
};

/** `kayitYetkisi` ara katmanının işlev hâli: fiş türü istek işlenirken belli olan uç noktalar için (e-Belge › Kaynak'tan silme) */
export async function kayitDuzeltmeYetkisi(req: Request, tur: keyof typeof KAYIT_MADDELERI): Promise<void> {
  const y = await kullaniciYetkisi(req);
  if (!(y.yonetici || birAcik(y, KAYIT_MADDELERI[tur].duzeltme))) throw ApiError.forbidden("Bu fişi düzeltme / silme yetkiniz yok.");
}

/** İstekte pozitif bir kimlik var mı (gövde alanı ya da :id) */
export const kimlikVar = (...alanlar: string[]) => (req: Request): boolean =>
  Number(req.params?.id) > 0 || alanlar.some((a) => Number((req.body || {})[a]) > 0);

/**
 * Okuma uçları için menü kapısı (docs/YETKI_DASHBOARD_ISCILIK_YOL_HARITASI.md Y8): ana ekran panellerinin verisi. Ekranla aynı
 * kural: Vezne İzleme (Vezne Ö → M) ve e-Banka Hesaplar (Banka ana menüsü). maddeler: herhangi biri açıksa geçer.
 */
export const OKUMA_MADDELERI: Record<string, Madde[]> = {
  vezneIzleme: [["vezne", "Ö"]],
  ebankaOzet: [["banka", null]],
};

export const okumaAcik = (y: KullaniciYetkisi, tur: keyof typeof OKUMA_MADDELERI): boolean =>
  y.yonetici || OKUMA_MADDELERI[tur].some(([a, h]) => (h ? menuMaddesiAcik(y, a, h) : anaMenuAcik(y, a)));

export const okumaYetkisi = (tur: keyof typeof OKUMA_MADDELERI) => (req: Request, _res: Response, next: NextFunction) => {
  kullaniciYetkisi(req)
    .then((y) => next(okumaAcik(y, tur) ? undefined : ApiError.forbidden("Bu bilgiyi görme yetkiniz yok.")))
    .catch(next);
};

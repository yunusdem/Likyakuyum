import { AuthService } from "../../services/authService";
import { DIZAYN_SON_SECILEN, dizaynOku, kartAyariOku, type FisDizayni } from "../../../Backend/src/services/belge/fisDizayn";

/**
 * Fiş dizaynı — istemci tarafı (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md FD3): önizleme penceresinde seçilen dizayn bu
 * bilgisayarda (kullanıcı + alan başına) hatırlanır. Kullanıcı kartında "Yazdırırken son seçilen" seçiliyse her baskı (F10 dahil)
 * bu son seçimi gönderir; öteki ayarlarda sunucu kartı / istatistiği kendisi çözer.
 */
export type DizaynliFis = "doviz" | "sarraf";

const anahtar = (tur: DizaynliFis): string => {
  const u = AuthService.getUser() as any;
  let db = "";
  try { db = localStorage.getItem("kuyumcu_erp_active_db") || ""; } catch { /* yok */ }
  return `likya_fis_dizayn_${tur}_${u?.id ?? u?.userId ?? "0"}_${db}`;
};

export const sonSecilenDizayn = (tur: DizaynliFis): FisDizayni | null => {
  try { return dizaynOku(localStorage.getItem(anahtar(tur))); } catch { return null; }
};

export const sonSecilenDizayniYaz = (tur: DizaynliFis, dizayn: number): void => {
  const d = dizaynOku(dizayn);
  if (d === null) return;
  try { localStorage.setItem(anahtar(tur), String(d)); } catch { /* yer yok */ }
};

/** Kullanıcı kartındaki ayar (oturum profilinden) */
export const kartDizaynAyari = (tur: DizaynliFis) => {
  const u = AuthService.getUser() as any;
  return kartAyariOku(tur === "doviz" ? u?.dovizFisDizayn : u?.sarrafFisDizayn);
};

/**
 * İsteğe konacak dizayn: girdide açıkça verilmişse o (pencerede seçilen), kart "son seçilen" ise son seçim; yoksa undefined
 * (sunucu kart → istatistik → 0 sırasıyla bulur).
 */
export const istekDizayni = (tur: DizaynliFis, girdi?: Record<string, any> | null): FisDizayni | undefined => {
  const acik = dizaynOku(girdi?.dizayn);
  if (acik !== null) return acik;
  if (kartDizaynAyari(tur) === DIZAYN_SON_SECILEN) return sonSecilenDizayn(tur) ?? undefined;
  return undefined;
};

/** Girdiye dizaynı ekler (yoksa alanı hiç koymaz) */
export const dizaynliGirdi = <T extends Record<string, any>>(tur: DizaynliFis, girdi: T): T => {
  const d = istekDizayni(tur, girdi);
  const { dizayn: _eski, ...kalan } = girdi as any;
  return (d === undefined ? kalan : { ...kalan, dizayn: d }) as T;
};

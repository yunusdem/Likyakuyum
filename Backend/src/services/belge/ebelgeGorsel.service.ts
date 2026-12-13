import { EBELGE_GORSEL_TURLERI, EbelgeGorselSqlRepository, type EbelgeGorselTuru } from "../../models/ebelgeGorselSql.repository.js";
import type { DbContext } from "../../models/belgeSql.repository.js";
import { ApiError } from "../../utils/ApiError.js";
import { logger } from "../../utils/logger.js";
import { gorselCoz } from "./belgeGorsel.service.js";
import { gorselHazirla, type EbelgeGorselleri } from "./ebelgeGorselXslt.js";

/**
 * e-Belge görselleri (logo / imza / kaşe) — docs/EBELGE_LOGO_KASE_YOL_HARITASI.md (K4, K5, K9).
 * Tarayıcı görseli küçültüp gönderir; sunucu yalnız küçültülmüş PNG / JPG'yi kabul eder.
 */
export const EBELGE_GORSEL_AZAMI_BAYT = 200 * 1024;
export const EBELGE_GORSEL_AZAMI_OLCU = 1600;

const TUR_ESLEME: Record<string, EbelgeGorselTuru> = { logo: "LOGO", imza: "IMZA", kase: "KASE", "kaşe": "KASE" };

/** URL'deki tür (logo / imza / kase) → depo türü; tanınmazsa 400 */
export function ebelgeGorselTuru(deger: unknown): EbelgeGorselTuru {
  const t = TUR_ESLEME[String(deger ?? "").trim().toLocaleLowerCase("tr-TR")];
  if (!t) throw ApiError.badRequest("Görsel türü logo, imza ya da kase olmalı.");
  return t;
}

/** Yüklenen görselin denetimi: PNG / JPG, en çok 200 KB ve 1600 × 1600, açılabilir olmalı */
export function ebelgeGorselDenetle(dataUrl: unknown): { mime: "image/png" | "image/jpeg"; veri: Buffer; en: number; boy: number } {
  const g = gorselCoz(dataUrl);
  if (g.veri.length > EBELGE_GORSEL_AZAMI_BAYT) {
    throw ApiError.badRequest(`Görsel küçültüldükten sonra da çok büyük (${Math.ceil(g.veri.length / 1024)} KB; en çok ${EBELGE_GORSEL_AZAMI_BAYT / 1024} KB).`);
  }
  if (g.genislik > EBELGE_GORSEL_AZAMI_OLCU || g.yukseklik > EBELGE_GORSEL_AZAMI_OLCU) {
    throw ApiError.badRequest(`Görsel ölçüsü çok büyük (${g.genislik} × ${g.yukseklik}; en çok ${EBELGE_GORSEL_AZAMI_OLCU} × ${EBELGE_GORSEL_AZAMI_OLCU} piksel).`);
  }
  // Şablona gömülürken ölçü baytlardan okunur; burada da okunabildiğini doğrula
  if (!gorselHazirla(g.veri)) throw ApiError.badRequest("Görselin ölçüsü okunamadı; başka bir PNG ya da JPG deneyin.");
  return { mime: g.mime, veri: g.veri, en: g.genislik, boy: g.yukseklik };
}

/* ---------- Önbellek: belge başına veritabanına gidilmesin ---------- */

const SURE_MS = 60_000;
const onbellek = new Map<string, { zaman: number; deger: EbelgeGorselleri }>();
const anahtar = (ctx?: DbContext) => `${ctx?.dbServer ?? ""}|${ctx?.dbName ?? ""}`.toLocaleLowerCase("tr-TR");

export function ebelgeGorselOnbellekTemizle(ctx?: DbContext): void {
  onbellek.delete(anahtar(ctx));
}

/**
 * Belgeye basılacak görseller (firma veritabanından). Okunamazsa boş döner: görsel yüzünden belge durmaz (K6).
 */
export async function ebelgeGorselleri(ctx?: DbContext): Promise<EbelgeGorselleri> {
  const k = anahtar(ctx);
  const hazir = onbellek.get(k);
  if (hazir && Date.now() - hazir.zaman < SURE_MS) return hazir.deger;
  try {
    const kayitlar = await EbelgeGorselSqlRepository.listele(ctx);
    const deger: EbelgeGorselleri = {};
    for (const r of kayitlar) {
      const g = gorselHazirla(r.veri);
      if (!g) continue;
      if (r.tur === "LOGO") deger.logo = g;
      else if (r.tur === "IMZA") deger.imza = g;
      else if (r.tur === "KASE") deger.kase = g;
    }
    onbellek.set(k, { zaman: Date.now(), deger });
    return deger;
  } catch (e: any) {
    logger.warn(`[ebelgeGorselleri] Görseller okunamadı, belge görselsiz gider: ${e?.message || e}`);
    return {};
  }
}

export class EbelgeGorselService {
  /** Firma Tanımları için: her tür → data URL + ölçü (yoksa null) */
  static async listele(ctx?: DbContext) {
    const kayitlar = await EbelgeGorselSqlRepository.listele(ctx);
    const sonuc: Record<string, { dataUrl: string; boyut: number; en: number; boy: number; tarih: string | null } | null> = {};
    for (const tur of EBELGE_GORSEL_TURLERI) sonuc[tur.toLowerCase()] = null;
    for (const r of kayitlar) {
      const g = gorselHazirla(r.veri);
      if (!g) continue;
      sonuc[r.tur.toLowerCase()] = { dataUrl: `data:${g.mime};base64,${g.base64}`, boyut: r.boyut, en: g.en, boy: g.boy, tarih: r.tarih };
    }
    return sonuc;
  }

  static async kaydet(tur: EbelgeGorselTuru, dataUrl: unknown, kullaniciId: number | null, ctx?: DbContext) {
    const g = ebelgeGorselDenetle(dataUrl);
    await EbelgeGorselSqlRepository.kaydet(tur, { mime: g.mime, veri: g.veri }, kullaniciId, ctx);
    ebelgeGorselOnbellekTemizle(ctx);
    return { tur: tur.toLowerCase(), boyut: g.veri.length, en: g.en, boy: g.boy };
  }

  static async sil(tur: EbelgeGorselTuru, ctx?: DbContext) {
    const adet = await EbelgeGorselSqlRepository.sil(tur, ctx);
    ebelgeGorselOnbellekTemizle(ctx);
    return { silindi: adet > 0 };
  }
}

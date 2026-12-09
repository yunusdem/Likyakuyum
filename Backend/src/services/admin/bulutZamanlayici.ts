import { adminYapilandirildiMi } from "../../config/adminDb.config.js";
import { env } from "../../config/env.config.js";
import { BulutSqlRepository } from "../../models/admin/bulutSql.repository.js";
import { logger } from "../../utils/logger.js";
import { TrZaman, trZaman } from "../../utils/zaman.utils.js";
import { devirZamanlayicisiniBaslat } from "../devir/devir.service.js";
import { klonYapilandirildiMi } from "./klon.service.js";
import { SilmeService } from "./silme.service.js";
import { YedekService } from "./yedek.service.js";

/**
 * Bulut firmaların gece işleri (yalnız klonlama hesabı tanımlı ana sunucuda çalışır):
 * - Türkiye saatiyle 02:00-05:00 arasında, son yedeği 7 günden eski her bulut firması yedeklenir (haftalık, tek dosya).
 * - Aynı pencerede bekleme süresi dolan silmeler uygulanır ve saklama süresi dolan eski yedekler temizlenir.
 * Sunucu o gece kapalıysa iş, açık olduğu ilk gece yapılır.
 */

export const YEDEK_ARALIK_GUN = 7;
const KONTROL_ARALIGI_MS = 10 * 60 * 1000;

export const geceIsPenceresi = (z: TrZaman): boolean => z.saat >= 2 && z.saat < 5;

let zamanlayici: NodeJS.Timeout | null = null;
let calisiyor = false;
let sonSilmeGunu = "";

export class BulutZamanlayici {
  /** Bir tur: pencere dışındaysa hiçbir şey yapmaz. `zorla` yalnız testler içindir. */
  public static async tur(zorla = false): Promise<{ yedeklenen: number; yedekHatasi: number; silme?: unknown } | null> {
    if (calisiyor) return null;
    const z = trZaman();
    if (!zorla && !geceIsPenceresi(z)) return null;
    calisiyor = true;
    try {
      let silme: unknown;
      if (zorla || sonSilmeGunu !== z.gun) {
        silme = await SilmeService.gunlukIs();
        sonSilmeGunu = z.gun;
      }
      let yedeklenen = 0;
      let yedekHatasi = 0;
      for (const f of await BulutSqlRepository.yedeklenecekler(YEDEK_ARALIK_GUN)) {
        if (!zorla && !geceIsPenceresi(trZaman())) break; // pencere kapandıysa kalanlar ertesi gece
        try {
          await YedekService.yedekle(null, f.firmaId);
          yedeklenen++;
        } catch {
          yedekHatasi++; // ayrıntı işlem kaydında (YEDEK_ALINAMADI)
        }
      }
      if (yedeklenen || yedekHatasi || silme) {
        logger.info(`[BULUT] Gece işi: ${yedeklenen} yedek, ${yedekHatasi} hata, silme: ${JSON.stringify(silme ?? null)}`);
      }
      return { yedeklenen, yedekHatasi, silme };
    } catch (err: any) {
      logger.error(`[BULUT] Gece işi yarıda kaldı: ${err?.message}`);
      return null;
    } finally {
      calisiyor = false;
    }
  }

  public static baslat(): void {
    // Yıl sonu devri: dakikada bir geçiş anı (01.01 00:00), yarım kalan devir temizliği (docs/DEVIR_YOL_HARITASI.md K23).
    // Test ortamında da çalışır: test kendi merkez veritabanını (LIKYA_ADMIN_TEST) kullanır, kendi devirlerini geçirir.
    devirZamanlayicisiniBaslat();
    if (zamanlayici) return;
    // Test ortamı gece yedek/silme yapmaz: aynı SQL sunucusunda canlının yedek dosyalarını ezmesin, veritabanı silmesin
    // (docs/CANLI_TEST_AYRIMI_YOL_HARITASI.md)
    if (env.ORTAM === "test") {
      logger.info("[BULUT] Test ortamı; gece yedek/silme işi kapalı.");
      return;
    }
    if (!klonYapilandirildiMi() || !adminYapilandirildiMi()) {
      logger.info("[BULUT] Klonlama hesabı veya admin veritabanı tanımlı değil; gece yedek/silme işi kapalı.");
      return;
    }
    zamanlayici = setInterval(() => void this.tur(), KONTROL_ARALIGI_MS);
    zamanlayici.unref();
    setTimeout(() => void this.tur(), 60_000).unref();
    logger.info("[BULUT] Gece yedek/silme zamanlayıcısı açık (Türkiye saatiyle 02:00-05:00).");
  }
}

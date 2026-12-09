import { env } from "../config/env.config.js";
import { logger } from "../utils/logger.js";
import { trZaman } from "../utils/zaman.utils.js";
import { PiyasaDenetim, type DenetimDurumu } from "../piyasa/denetim.js";
import { PiyasaService } from "./piyasa.service.js";

/**
 * Piyasa kaynak denetiminin günlük turu ve panel uçları (docs/PIYASA_YOL_HARITASI.md "Kaynak denetimi", D4).
 * Zamanlayıcı 10 dk'da bir uyanır; Türkiye saatiyle 09:00'dan sonra günde bir kez tüm siteleri denetler. Sunucu gün içinde
 * yeniden başlarsa (deploy) ilk turda o günün denetimi yapılır → bellekteki sonuç boş kalmaz. Kurulum (exe) modunda çalışmaz.
 */
const KONTROL_ARALIGI_MS = 10 * 60 * 1000;
const ILK_GECIKME_MS = 60_000;
const GUNLUK_SAAT = 9;

let zamanlayici: NodeJS.Timeout | null = null;
let sonGun = "";

const ozet = (d: DenetimDurumu): string => {
  const say = (s: string) => d.kaynaklar.reduce((n, k) => n + k.bulgular.filter((b) => b.seviye === s).length, 0);
  return `${d.kaynaklar.length} site · ${say("hata")} hata, ${say("uyari")} uyarı, ${say("bilgi")} bilgi`;
};

export class PiyasaDenetimService {
  public static durum(): DenetimDurumu {
    return PiyasaDenetim.durum();
  }

  public static async calistir(): Promise<DenetimDurumu> {
    const d = await PiyasaService.tamDenetim("elle");
    logger.info(`[piyasa-denetim] Elle denetim: ${ozet(d)}`);
    return d;
  }
}

export class PiyasaDenetimZamanlayici {
  /** Bir tur; `zorla` yalnız testler içindir. */
  public static async tur(zorla = false): Promise<DenetimDurumu | null> {
    const z = trZaman();
    if (!zorla && (z.saat < GUNLUK_SAAT || sonGun === z.gun)) return null;
    sonGun = z.gun;
    try {
      const d = await PiyasaService.tamDenetim("gunluk");
      logger.info(`[piyasa-denetim] Günlük denetim: ${ozet(d)}`);
      return d;
    } catch (err: any) {
      logger.error(`[piyasa-denetim] Günlük denetim yapılamadı: ${err?.message ?? err}`);
      return null;
    }
  }

  public static baslat(): void {
    if (env.KURULUM_MODU || zamanlayici) return;
    setTimeout(() => void this.tur(), ILK_GECIKME_MS).unref();
    zamanlayici = setInterval(() => void this.tur(), KONTROL_ARALIGI_MS);
    zamanlayici.unref();
  }

  public static durdur(): void {
    if (zamanlayici) clearInterval(zamanlayici);
    zamanlayici = null;
  }
}

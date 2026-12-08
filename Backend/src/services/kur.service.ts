import {
  KurSqlRepository,
  KurTablosuModel,
  SaveKurTablosuDto,
} from "../models/kurSql.repository.js";
import { ApiError } from "../utils/ApiError.js";
import { logger } from "../utils/logger.js";

export class KurService {
  public static async getTablo(
    params: {
      tur: number;
      tarih?: string;
      id?: number;
    },
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<KurTablosuModel | null> {
    if (params.tur === undefined || isNaN(params.tur)) {
      throw ApiError.badRequest("Geçerli bir kur türü (TUR) belirtilmelidir.");
    }
    return KurSqlRepository.findTablo(params, dbContext);
  }

  public static async saveTablo(
    dto: SaveKurTablosuDto,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<KurTablosuModel> {
    if (dto.tur === undefined || isNaN(dto.tur)) {
      throw ApiError.badRequest("Geçerli bir kur türü (TUR) belirtilmelidir.");
    }
    return KurSqlRepository.saveViaProcedure(dto, dbContext);
  }

  public static async sakla(
    params: {
      kaynakKurTablosuId: number;
      targetTur?: number;
      zaman?: string;
    },
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<KurTablosuModel> {
    if (!params.kaynakKurTablosuId) {
      throw ApiError.badRequest("Saklanacak kaynak kur tablosu seçilmelidir.");
    }
    const targetTur = params.targetTur !== undefined ? params.targetTur : 2;
    return KurSqlRepository.sakla(params.kaynakKurTablosuId, targetTur, params.zaman, dbContext);
  }

  public static async getStoredDates(
    tur: number = 2,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<{ id: number; tarih: string; zaman: string }[]> {
    return KurSqlRepository.getStoredDates(tur, dbContext);
  }

  public static async deleteTablo(
    id: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<boolean> {
    if (!id) {
      throw ApiError.badRequest("Silinecek kur tablosu ID belirtilmelidir.");
    }
    return KurSqlRepository.deleteKurTablosu(id, dbContext);
  }

  private static tcmbCache: { timestamp: number; rates: TcmbKurlari } | null = null;
  /** Aynı anda gelen istekler TCMB'ye tek bağlantıyla gider */
  private static tcmbIstek: Promise<TcmbKurlari> | null = null;

  /**
   * TCMB today.xml. TCMB'nin TLS el sıkışması 3–4 sn sürüyor ve bağlantıyı zaman zaman kesiyor
   * (08.12.2026 ölçümü): deneme başına TCMB_DENEME_MS, en çok TCMB_DENEME_SAYISI deneme, sebep log'a yazılır.
   * Hepsi düşerse son alınan kurlar, o da yoksa boş nesne döner.
   */
  public static async fetchTcmbRates(): Promise<TcmbKurlari> {
    if (this.tcmbCache && Date.now() - this.tcmbCache.timestamp < 3000) {
      return this.tcmbCache.rates;
    }
    if (!this.tcmbIstek) {
      this.tcmbIstek = KurService.tcmbCek().finally(() => {
        KurService.tcmbIstek = null;
      });
    }
    return this.tcmbIstek;
  }

  private static async tcmbCek(): Promise<TcmbKurlari> {
    for (let deneme = 1; deneme <= TCMB_DENEME_SAYISI; deneme++) {
      const baslangic = Date.now();
      try {
        const response = await fetch(TCMB_ADRES, {
          headers: { "User-Agent": "Mozilla/5.0" },
          signal: AbortSignal.timeout(TCMB_DENEME_MS),
        });
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        const xmlText = await response.text();
        const rates = tcmbXmlCoz(xmlText);
        if (Object.keys(rates).length === 0) {
          throw new Error(`yanıtta döviz yok: ${xmlText.replace(/\s+/g, " ").slice(0, 150)}`);
        }
        if (deneme > 1) {
          logger.info(`TCMB kurları ${deneme}. denemede alındı (${Date.now() - baslangic} ms)`);
        }
        this.tcmbCache = { timestamp: Date.now(), rates };
        return rates;
      } catch (err: any) {
        logger.warn(
          `TCMB kurları alınamadı (deneme ${deneme}/${TCMB_DENEME_SAYISI}, ${Date.now() - baslangic} ms): ${tcmbHataMetni(err)}`
        );
        if (deneme < TCMB_DENEME_SAYISI) {
          await new Promise((r) => setTimeout(r, 500));
        }
      }
    }
    return this.tcmbCache?.rates || {};
  }
}

export type TcmbKurlari = Record<
  string,
  { forexBuying?: number; forexSelling?: number; banknoteBuying?: number; banknoteSelling?: number }
>;

const TCMB_ADRES = "https://www.tcmb.gov.tr/kurlar/today.xml";
/** Canlı sunucudan her istek ~9,1–9,3 sn sürüyor (08.12.2026 ölçümü); kesilen bağlantı ECONNRESET verir */
const TCMB_DENEME_MS = 10000;
const TCMB_DENEME_SAYISI = 3;

const tcmbHataMetni = (err: any): string => {
  if (err?.name === "TimeoutError") return `zaman aşımı (${TCMB_DENEME_MS / 1000} sn)`;
  const neden = err?.cause;
  return [err?.message ?? String(err), neden?.code, neden?.message].filter(Boolean).join(" | ");
};

/** today.xml → döviz kodu başına kurlar (boş etiket undefined) */
export const tcmbXmlCoz = (xmlText: string): TcmbKurlari => {
  const rates: TcmbKurlari = {};
  const currencyRegex = /<Currency\s+CrossOrder="[^"]*"\s+Kod="([^"]+)"\s+CurrencyCode="([^"]+)">([\s\S]*?)<\/Currency>/g;
  let match: RegExpExecArray | null;

  while ((match = currencyRegex.exec(xmlText)) !== null) {
    const code = match[1];
    const content = match[3];

    const parseTag = (tag: string): number | undefined => {
      const m = new RegExp(`<${tag}>([^<]+)<\/${tag}>`).exec(content);
      if (m && m[1] && m[1].trim()) {
        const val = parseFloat(m[1].replace(",", "."));
        return isNaN(val) ? undefined : val;
      }
      return undefined;
    };

    rates[code] = {
      forexBuying: parseTag("ForexBuying"),
      forexSelling: parseTag("ForexSelling"),
      banknoteBuying: parseTag("BanknoteBuying"),
      banknoteSelling: parseTag("BanknoteSelling"),
    };
  }
  return rates;
};

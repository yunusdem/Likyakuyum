import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { ApiError } from "../utils/ApiError.js";
import { DbBaglam } from "./ticariStokSql.repository.js";
import { TelefonAdayi, telefonLikeDeseni } from "../services/hizliCari/hizliCariKural.js";

/**
 * Ödemede kısa yoldan cari (docs/TICARI_ADISYON_YOL_HARITASI.md §17 İ2). Cari açma Yusuf'un CariService.createCariKart'ından
 * (SODVZ_CARI_KART_KAYDET) geçer; burada yalnız telefonla aday arama ve aynı telefonun aynı anda iki kez açılmasını önleyen kilit var.
 */
export class HizliCariSqlRepository {
  /** TELEFON'unda bu 10 hane sırayla geçen kartlar (ayraçtan bağımsız ön süzgeç; kesin eşleşme hizliCariKural.telefonEslesir) */
  static async telefonAdaylari(ctx: DbBaglam | undefined, tel10: string): Promise<TelefonAdayi[]> {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const r = await pool
      .request()
      .input("DESEN", sql.VarChar(40), telefonLikeDeseni(tel10))
      .query(`
        SELECT TOP 50 CARI_KART_ID, RTRIM(ISNULL(KOD, '')) AS KOD, RTRIM(ISNULL(AD, '')) AS AD, TELEFON
        FROM dbo.TODVZ_CARI_KART WITH (NOLOCK)
        WHERE TELEFON LIKE @DESEN
        ORDER BY CARI_KART_ID
      `);
    return (r.recordset || []).map((x: any) => ({ id: Number(x.CARI_KART_ID), kod: String(x.KOD), ad: String(x.AD), telefon: x.TELEFON ?? null }));
  }

  /**
   * Aynı firmada aynı telefon için kilit: işlem açılır, sp_getapplock (işlem sahipli) alınır, iş bitince işlem kapanır, kilit düşer.
   * Birden çok uygulama süreci aynı veritabanına yazsa da aynı telefonla iki cari açılmaz. Kilit 15 sn'de alınamazsa hata.
   */
  static async telefonKilidiyle<T>(ctx: DbBaglam | undefined, tel10: string, is: () => Promise<T>): Promise<T> {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const islem = new sql.Transaction(pool);
    await islem.begin();
    try {
      const k = await new sql.Request(islem)
        .input("KAYNAK", sql.NVarChar(255), `LKY_HIZLI_CARI_${tel10}`)
        .query(`DECLARE @S INT; EXEC @S = sp_getapplock @Resource = @KAYNAK, @LockMode = 'Exclusive', @LockOwner = 'Transaction', @LockTimeout = 15000; SELECT @S AS S;`);
      const durum = Number(k.recordset?.[0]?.S);
      if (!(durum >= 0)) throw ApiError.conflict("Aynı telefonla başka bir cari açılıyor; birazdan yeniden deneyin.");
      return await is();
    } finally {
      await islem.rollback().catch(() => undefined);
    }
  }
}

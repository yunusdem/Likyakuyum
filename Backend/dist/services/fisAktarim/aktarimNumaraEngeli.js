import sql from "mssql";
import { getDbPool } from "../../config/mssql.config.js";
import { logger } from "../../utils/logger.js";
import { aktarimYonu, tanimYonuOku } from "./fisAktarimYon.js";
/**
 * Sarraf fişinde Shift+F2 silmede GİB numarası kaydırılmadan önce alan geçişi aktarımı denetimi (docs/ALAN_FIS_AKTARIM.md §4.12).
 *
 * Bu alan fişlerini başka bir alana aktarıyorsa (A → R) serinin numaraları iki alanda ortaktır: aktarılan kopyalar R'de A'daki
 * numarayla durur, R'nin kendi belgeleri aynı seriden numara alır. R'de serinin silinen numaraya eşit ya da ondan büyük bir numarası
 * varsa A'da numara kaydırılmaz (kayan numara R'deki bir belgeyle çakışır, sayaç geri alınırsa sonraki belge R'de kullanılmış numarayı
 * alır). R açılamıyorsa da kaydırılmaz: seride boşluk kalır ama numara çakışmaz.
 *
 * Döner: kaydırmaya engel nedeni; bu alan aktarım kaynağı değilse ya da R'de sonraki numara yoksa null.
 */
export async function hedefteSonrakiNumara(kaynak, no) {
    const temiz = String(no || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{3}\d{4}\d{9}$/.test(temiz))
        return null;
    const pool = await getDbPool(kaynak.dbServer, kaynak.dbName);
    const t = await tanimYonuOku(pool);
    if (!t.isaret || !t.diger)
        return null;
    const y = await aktarimYonu(kaynak, pool).catch((e) => ({ yon: null, uyari: String(e?.message || e) }));
    if (!y.yon) {
        // İşaretli ama hedef kullanılamıyor (açılamadı, karşılıklı işaret…): R denetlenemez
        return y.uyari ? `Fiş Aktarma Alanı denetlenemedi (${y.uyari})` : null;
    }
    try {
        const R = await getDbPool(y.yon.hedef.dbServer, y.yon.hedef.dbName);
        const r = await R.request()
            .input("ONEK", sql.VarChar(7), temiz.slice(0, 7))
            .input("N", sql.Int, Number(temiz.slice(7))).query(`
        DECLARE @B VARCHAR(16) = NULL;
        IF OBJECT_ID('dbo.TODVZ_SARRAF_FISI','U') IS NOT NULL
          SELECT TOP 1 @B = RTRIM(IRSALIYE_NO) FROM dbo.TODVZ_SARRAF_FISI
          WHERE LEN(IRSALIYE_NO) = 16 AND LEFT(IRSALIYE_NO, 7) = @ONEK AND TRY_CAST(RIGHT(RTRIM(IRSALIYE_NO), 9) AS INT) >= @N;
        IF @B IS NULL AND OBJECT_ID('dbo.TODVZ_FATURA','U') IS NOT NULL
          EXEC sp_executesql N'SELECT TOP 1 @b = RTRIM(FATURA_NO) FROM dbo.TODVZ_FATURA
            WHERE LEN(FATURA_NO) = 16 AND LEFT(FATURA_NO, 7) = @o AND TRY_CAST(RIGHT(RTRIM(FATURA_NO), 9) AS INT) >= @n',
            N'@b VARCHAR(16) OUTPUT, @o VARCHAR(7), @n INT', @b = @B OUTPUT, @o = @ONEK, @n = @N;
        IF @B IS NULL AND OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN','U') IS NOT NULL
          EXEC sp_executesql N'SELECT TOP 1 @b = RTRIM(BELGE_NO) FROM dbo.TODVZ_EBELGE_GIDEN
            WHERE LEN(BELGE_NO) = 16 AND LEFT(BELGE_NO, 7) = @o AND TRY_CAST(RIGHT(RTRIM(BELGE_NO), 9) AS INT) >= @n',
            N'@b VARCHAR(16) OUTPUT, @o VARCHAR(7), @n INT', @b = @B OUTPUT, @o = @ONEK, @n = @N;
        SELECT @B AS B;`);
        const b = r.recordset?.[0]?.B;
        return b ? `${b} numarası Fiş Aktarma Alanı'nda (${y.yon.hedef.dbName}) kullanılıyor` : null;
    }
    catch (e) {
        logger.warn(`[Sarraf sil] Fiş Aktarma Alanı (${y.yon.hedef.dbName}) denetlenemedi: ${e?.message || e}`);
        return `Fiş Aktarma Alanı (${y.yon.hedef.dbName}) denetlenemedi`;
    }
}

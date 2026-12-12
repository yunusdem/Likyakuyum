import sql from "mssql";
import { getAdminPool } from "../../config/adminDb.config.js";
const json = (v) => {
    if (!v)
        return null;
    try {
        return JSON.parse(String(v));
    }
    catch {
        return null;
    }
};
const satir = (r) => ({
    silmeId: r.SILME_ID,
    firmaId: r.FIRMA_ID,
    dbName: r.DB_NAME,
    yapan: r.YAPAN,
    durum: r.DURUM,
    istek: json(r.ISTEK),
    sonuc: json(r.SONUC),
    silinenAdet: Number(r.SILINEN_ADET) || 0,
    silinemeyenAdet: Number(r.SILINEMEYEN_ADET) || 0,
    yedekDosyasi: r.YEDEK_DOSYASI ?? null,
    yedekSilindi: r.YEDEK_SILINDI ?? null,
    baslangic: r.BASLANGIC,
    bitis: r.BITIS ?? null,
    hata: r.HATA ?? null,
});
let tabloVar = null;
let silinenlerKolonu = null;
/** SILINENLER (V31) büyük olabilir: listelerde okunmaz */
const KOLONLAR = `SILME_ID, FIRMA_ID, DB_NAME, YAPAN, DURUM, ISTEK, SONUC, SILINEN_ADET, SILINEMEYEN_ADET, YEDEK_DOSYASI, YEDEK_SILINDI,
  BASLANGIC, BITIS, SON_SINYAL, HATA`;
export class SilmeGecmisiSqlRepository {
    static async tabloVarMi() {
        if (tabloVar)
            return true;
        const pool = await getAdminPool();
        const r = await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.ADM_SILME_GECMISI') IS NULL THEN 0 ELSE 1 END AS VAR`);
        tabloVar = Number(r.recordset[0]?.VAR) === 1;
        return tabloVar;
    }
    static async baslat(v) {
        const pool = await getAdminPool();
        const r = await pool
            .request()
            .input("firmaId", sql.Int, v.firmaId)
            .input("db", sql.NVarChar(128), v.dbName)
            .input("yapan", sql.NVarChar(100), v.yapan.slice(0, 100))
            .input("istek", sql.NVarChar(sql.MAX), JSON.stringify(v.istek ?? null)).query(`
        INSERT INTO dbo.ADM_SILME_GECMISI (FIRMA_ID, DB_NAME, YAPAN, ISTEK, SON_SINYAL)
        OUTPUT inserted.SILME_ID
        VALUES (@firmaId, @db, @yapan, @istek, GETDATE())`);
        return Number(r.recordset[0].SILME_ID);
    }
    static async yedekYaz(silmeId, dosya) {
        const pool = await getAdminPool();
        await pool
            .request()
            .input("id", sql.Int, silmeId)
            .input("d", sql.NVarChar(400), dosya)
            .query(`UPDATE dbo.ADM_SILME_GECMISI SET YEDEK_DOSYASI = @d, SON_SINYAL = GETDATE() WHERE SILME_ID = @id`);
    }
    static async sinyal(silmeId) {
        const pool = await getAdminPool();
        await pool.request().input("id", sql.Int, silmeId).query(`UPDATE dbo.ADM_SILME_GECMISI SET SON_SINYAL = GETDATE() WHERE SILME_ID = @id`);
    }
    /** Göç 007'nin eski hâliyle kurulmuş merkezde SILINENLER kolonu olmayabilir */
    static async silinenlerKolonuVar() {
        if (silinenlerKolonu !== null)
            return silinenlerKolonu;
        const pool = await getAdminPool();
        const r = await pool.request().query(`SELECT COL_LENGTH('dbo.ADM_SILME_GECMISI', 'SILINENLER') AS L`);
        silinenlerKolonu = r.recordset[0]?.L != null;
        return silinenlerKolonu;
    }
    static async bitir(silmeId, v) {
        const pool = await getAdminPool();
        if (v.kayitlar && (await this.silinenlerKolonuVar())) {
            await pool
                .request()
                .input("id", sql.Int, silmeId)
                .input("k", sql.NVarChar(sql.MAX), JSON.stringify(v.kayitlar))
                .query(`UPDATE dbo.ADM_SILME_GECMISI SET SILINENLER = @k WHERE SILME_ID = @id`);
        }
        await pool
            .request()
            .input("id", sql.Int, silmeId)
            .input("durum", sql.VarChar(12), v.durum)
            .input("sonuc", sql.NVarChar(sql.MAX), JSON.stringify(v.sonuc ?? null))
            .input("silinen", sql.Int, v.silinen)
            .input("silinemeyen", sql.Int, v.silinemeyen)
            .input("hata", sql.NVarChar(2000), v.hata ? v.hata.slice(0, 2000) : null).query(`
        UPDATE dbo.ADM_SILME_GECMISI
        SET DURUM = @durum, SONUC = @sonuc, SILINEN_ADET = @silinen, SILINEMEYEN_ADET = @silinemeyen, HATA = @hata,
            BITIS = GETDATE(), SON_SINYAL = GETDATE()
        WHERE SILME_ID = @id`);
    }
    static async getir(silmeId) {
        const pool = await getAdminPool();
        const r = await pool.request().input("id", sql.Int, silmeId).query(`SELECT ${KOLONLAR} FROM dbo.ADM_SILME_GECMISI WHERE SILME_ID = @id`);
        return r.recordset[0] ? satir(r.recordset[0]) : null;
    }
    /** Silinen kayıtların listesi (V31); kolon yoksa ya da yazılmamışsa null */
    static async silinenler(silmeId) {
        if (!(await this.silinenlerKolonuVar()))
            return null;
        const pool = await getAdminPool();
        const r = await pool.request().input("id", sql.Int, silmeId).query(`SELECT SILINENLER FROM dbo.ADM_SILME_GECMISI WHERE SILME_ID = @id`);
        const v = json(r.recordset[0]?.SILINENLER);
        return Array.isArray(v) ? v : null;
    }
    static async firmaListesi(firmaId, adet = 100) {
        const pool = await getAdminPool();
        const r = await pool
            .request()
            .input("firmaId", sql.Int, firmaId)
            .input("adet", sql.Int, adet)
            .query(`SELECT TOP (@adet) ${KOLONLAR} FROM dbo.ADM_SILME_GECMISI WHERE FIRMA_ID = @firmaId ORDER BY SILME_ID DESC`);
        return r.recordset.map(satir);
    }
    /** Süreç yeniden başladığında yarım kalmış işler (uygulama silmenin ortasında kapandı) HATA'ya çekilir. */
    static async yarimKalanlariKapat() {
        const pool = await getAdminPool();
        const r = await pool.request().query(`
      UPDATE dbo.ADM_SILME_GECMISI
      SET DURUM = 'HATA', BITIS = GETDATE(),
          HATA = N'Uygulama silmenin ortasında yeniden başladı; iş yarım kaldı. Silinenler ve yedek dosyası geçerlidir.'
      WHERE DURUM = 'CALISIYOR'`);
        return r.rowsAffected[0] || 0;
    }
    /** 30 günü dolan silme yedekleri (V8) */
    static async suresiDolanYedekler(gun) {
        const pool = await getAdminPool();
        const r = await pool.request().input("gun", sql.Int, gun).query(`
      SELECT SILME_ID, YEDEK_DOSYASI FROM dbo.ADM_SILME_GECMISI
      WHERE YEDEK_DOSYASI IS NOT NULL AND YEDEK_SILINDI IS NULL AND BASLANGIC < DATEADD(DAY, -@gun, GETDATE())`);
        return r.recordset.map((x) => ({ silmeId: x.SILME_ID, yedekDosyasi: x.YEDEK_DOSYASI }));
    }
    static async yedekSilindi(silmeId) {
        const pool = await getAdminPool();
        await pool.request().input("id", sql.Int, silmeId).query(`UPDATE dbo.ADM_SILME_GECMISI SET YEDEK_SILINDI = GETDATE() WHERE SILME_ID = @id`);
    }
}

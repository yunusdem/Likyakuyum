import sql from "mssql";
import { getAdminPool } from "../../config/adminDb.config.js";

/**
 * ADM_SERVIS_SIFRE (Backend/migrations-admin/007_servis_silme.sql): müşteri numarası başına tek servis şifresi
 * (docs/VERI_SILME_SERVIS_YOL_HARITASI.md V12, V13, V17). Şifre bu katmana yalnız bcrypt özetiyle gelir.
 */

export interface ServisSifreKaydi {
  servisSifreId: number;
  musteriNo: string;
  sifreHash: string;
  sifreDegismeli: boolean;
  yanlisDeneme: number;
  /** Kilit sürüyorsa kalan saniye; kilit yoksa 0 */
  kilitKalanSn: number;
  sonGiris: Date | null;
  olusturma: Date;
  guncelleme: Date;
}

const satir = (r: any): ServisSifreKaydi => ({
  servisSifreId: r.SERVIS_SIFRE_ID,
  musteriNo: String(r.MUSTERI_NO),
  sifreHash: String(r.SIFRE_HASH),
  sifreDegismeli: !!r.SIFRE_DEGISMELI,
  yanlisDeneme: Number(r.YANLIS_DENEME) || 0,
  kilitKalanSn: Math.max(0, Number(r.KILIT_KALAN_SN) || 0),
  sonGiris: r.SON_GIRIS ?? null,
  olusturma: r.OLUSTURMA,
  guncelleme: r.GUNCELLEME,
});

const SECIM = `SELECT SERVIS_SIFRE_ID, MUSTERI_NO, SIFRE_HASH, SIFRE_DEGISMELI, YANLIS_DENEME, SON_GIRIS, OLUSTURMA, GUNCELLEME,
                      CASE WHEN KILIT_BITIS > GETDATE() THEN DATEDIFF(SECOND, GETDATE(), KILIT_BITIS) ELSE 0 END AS KILIT_KALAN_SN
               FROM dbo.ADM_SERVIS_SIFRE`;

let tabloVar: boolean | null = null;

export class ServisSifreSqlRepository {
  /** Göç 007 kurulmadan önce panel "kurulu değil" der; olumsuz sonuç önbelleğe alınmaz (sürüm yayınlanınca hemen görünsün). */
  public static async tabloVarMi(): Promise<boolean> {
    if (tabloVar) return true;
    const pool = await getAdminPool();
    const r = await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.ADM_SERVIS_SIFRE') IS NULL THEN 0 ELSE 1 END AS VAR`);
    tabloVar = Number(r.recordset[0]?.VAR) === 1;
    return tabloVar;
  }

  public static async musteriNoIleBul(musteriNo: string): Promise<ServisSifreKaydi | null> {
    const pool = await getAdminPool();
    const r = await pool.request().input("no", sql.VarChar(20), musteriNo).query(`${SECIM} WHERE MUSTERI_NO = @no`);
    return r.recordset[0] ? satir(r.recordset[0]) : null;
  }

  public static async idIleBul(servisSifreId: number): Promise<ServisSifreKaydi | null> {
    const pool = await getAdminPool();
    const r = await pool.request().input("id", sql.Int, servisSifreId).query(`${SECIM} WHERE SERVIS_SIFRE_ID = @id`);
    return r.recordset[0] ? satir(r.recordset[0]) : null;
  }

  /** Yeni şifre yazar (yoksa satırı açar), deneme sayacını ve kilidi sıfırlar; kaydın kimliğini döner. */
  public static async sifreYaz(musteriNo: string, sifreHash: string, sifreDegismeli: boolean): Promise<number> {
    const pool = await getAdminPool();
    const r = await pool
      .request()
      .input("no", sql.VarChar(20), musteriNo)
      .input("hash", sql.VarChar(200), sifreHash)
      .input("degismeli", sql.Bit, sifreDegismeli ? 1 : 0).query(`
        MERGE dbo.ADM_SERVIS_SIFRE WITH (HOLDLOCK) AS H
        USING (SELECT @no AS MUSTERI_NO) AS K ON H.MUSTERI_NO = K.MUSTERI_NO
        WHEN MATCHED THEN UPDATE SET SIFRE_HASH = @hash, SIFRE_DEGISMELI = @degismeli, YANLIS_DENEME = 0, KILIT_BITIS = NULL, GUNCELLEME = GETDATE()
        WHEN NOT MATCHED THEN INSERT (MUSTERI_NO, SIFRE_HASH, SIFRE_DEGISMELI) VALUES (@no, @hash, @degismeli)
        OUTPUT inserted.SERVIS_SIFRE_ID;
      `);
    return Number(r.recordset[0].SERVIS_SIFRE_ID);
  }

  /**
   * Yanlış denemeyi sayar; sınıra ulaşınca kilitler ve sayacı sıfırlar. Tek cümlede yapılır (eşzamanlı iki yanlış deneme
   * sayacı atlatamaz). Kilitlendiyse true döner.
   */
  public static async yanlisDeneme(servisSifreId: number, sinir: number, kilitDakika: number): Promise<boolean> {
    const pool = await getAdminPool();
    const r = await pool
      .request()
      .input("id", sql.Int, servisSifreId)
      .input("sinir", sql.Int, sinir)
      .input("dk", sql.Int, kilitDakika).query(`
        UPDATE dbo.ADM_SERVIS_SIFRE SET
          KILIT_BITIS = CASE WHEN YANLIS_DENEME + 1 >= @sinir THEN DATEADD(MINUTE, @dk, GETDATE()) ELSE KILIT_BITIS END,
          YANLIS_DENEME = CASE WHEN YANLIS_DENEME + 1 >= @sinir THEN 0 ELSE YANLIS_DENEME + 1 END
        OUTPUT CASE WHEN deleted.YANLIS_DENEME + 1 >= @sinir THEN 1 ELSE 0 END AS KILITLENDI
        WHERE SERVIS_SIFRE_ID = @id;
      `);
    return Number(r.recordset[0]?.KILITLENDI) === 1;
  }

  public static async basariliGiris(servisSifreId: number): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, servisSifreId)
      .query(`UPDATE dbo.ADM_SERVIS_SIFRE SET YANLIS_DENEME = 0, KILIT_BITIS = NULL, SON_GIRIS = GETDATE() WHERE SERVIS_SIFRE_ID = @id`);
  }
}

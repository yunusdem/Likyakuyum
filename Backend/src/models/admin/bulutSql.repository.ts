import sql from "mssql";
import { getAdminPool } from "../../config/adminDb.config.js";

/** Bulut firmaların yedek ve silme kayıtları (ADM_FIRMA ek kolonları) ve indirme bağlantıları (ADM_INDIRME_BAGLANTISI). */

export interface YedeklenecekFirma {
  firmaId: number;
  firmaKodu: string;
  dbName: string;
  yedekTarihi: Date | null;
}

export interface SilinecekFirma {
  firmaId: number;
  firmaKodu: string;
  dbServer: string;
  dbName: string;
  dbUser: string | null;
  silinmePlani: Date;
  yedekDosya: string | null;
}

export class BulutSqlRepository {
  /** Haftalık yedek sırası: yedeklenebilir durumdaki bulut firmaları, son yedeği `gun` günden eski olanlar önce. */
  public static async yedeklenecekler(gun: number): Promise<YedeklenecekFirma[]> {
    const pool = await getAdminPool();
    const res = await pool.request().input("gun", sql.Int, gun).query(`
      SELECT FIRMA_ID, FIRMA_KODU, DB_NAME, YEDEK_TARIHI FROM dbo.ADM_FIRMA
      WHERE BAGLANTI_MODU = 'cloud' AND DURUM IN ('AKTIF', 'DONDURULMUS', 'PASIF', 'SILINECEK')
        AND (YEDEK_TARIHI IS NULL OR YEDEK_TARIHI < DATEADD(DAY, -@gun, GETDATE()))
      ORDER BY CASE WHEN YEDEK_TARIHI IS NULL THEN 0 ELSE 1 END, YEDEK_TARIHI`);
    return res.recordset.map((r: any) => ({
      firmaId: r.FIRMA_ID,
      firmaKodu: r.FIRMA_KODU,
      dbName: r.DB_NAME,
      yedekTarihi: r.YEDEK_TARIHI ?? null,
    }));
  }

  public static async yedekYaz(firmaId: number, dosya: string, boyut: number): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("dosya", sql.NVarChar(400), dosya)
      .input("boyut", sql.BigInt, boyut)
      .query(`UPDATE dbo.ADM_FIRMA SET YEDEK_DOSYA = @dosya, YEDEK_TARIHI = GETDATE(), YEDEK_BOYUT = @boyut WHERE FIRMA_ID = @id`);
  }

  public static async yedekDosyasi(firmaId: number): Promise<string | null> {
    const pool = await getAdminPool();
    const res = await pool.request().input("id", sql.Int, firmaId).query(`SELECT YEDEK_DOSYA FROM dbo.ADM_FIRMA WHERE FIRMA_ID = @id`);
    return res.recordset[0]?.YEDEK_DOSYA ?? null;
  }

  /** "Sil": durum SILINECEK, kalıcı silinme +gun gün sonra. Yalnız AKTIF/DONDURULMUS/PASIF firmada geçerli. */
  public static async silmePlanla(firmaId: number, gun: number, adminId: number): Promise<boolean> {
    const pool = await getAdminPool();
    const res = await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("gun", sql.Int, gun)
      .input("adminId", sql.Int, adminId)
      .query(`
        UPDATE dbo.ADM_FIRMA SET DURUM = 'SILINECEK', DURUM_TARIHI = GETDATE(),
               DURUM_NOTU = N'Silme istendi; ' + CONVERT(nvarchar(10), DATEADD(DAY, @gun, GETDATE()), 104) + N' tarihinde kalıcı silinecek.',
               SILINME_PLANI = DATEADD(DAY, @gun, GETDATE()), SILINME_ISTEYEN_ADMIN_ID = @adminId
        WHERE FIRMA_ID = @id AND DURUM IN ('AKTIF', 'DONDURULMUS', 'PASIF')`);
    return (res.rowsAffected[0] ?? 0) > 0;
  }

  public static async silmeGeriAl(firmaId: number): Promise<boolean> {
    const pool = await getAdminPool();
    const res = await pool.request().input("id", sql.Int, firmaId).query(`
      UPDATE dbo.ADM_FIRMA SET DURUM = 'AKTIF', DURUM_TARIHI = GETDATE(), DURUM_NOTU = N'Silme geri alındı.',
             SILINME_PLANI = NULL, SILINME_ISTEYEN_ADMIN_ID = NULL
      WHERE FIRMA_ID = @id AND DURUM = 'SILINECEK'`);
    return (res.rowsAffected[0] ?? 0) > 0;
  }

  /**
   * "Şimdi Kalıcı Sil" (sıfırlama) bitti: silinecek firma aktif olur (silme planı iptal), haftalık yedek kaydı boşalır (o dosya eski veriyi
   * içerirdi; gece işi yeni firmanın yedeğini alır). Dondurulmuş / pasif firmanın durumu korunur. Silinmiş firmada hiçbir şey yapmaz.
   * docs/FIRMA_SIFIRLAMA_YOL_HARITASI.md K2.
   */
  public static async sifirlandiIsaretle(firmaId: number): Promise<{ aktifeDondu: boolean }> {
    const pool = await getAdminPool();
    const res = await pool.request().input("id", sql.Int, firmaId).query(`
      DECLARE @eski VARCHAR(20) = (SELECT DURUM FROM dbo.ADM_FIRMA WHERE FIRMA_ID = @id);
      UPDATE dbo.ADM_FIRMA SET
             DURUM = CASE WHEN DURUM = 'SILINECEK' THEN 'AKTIF' ELSE DURUM END,
             DURUM_TARIHI = CASE WHEN DURUM = 'SILINECEK' THEN GETDATE() ELSE DURUM_TARIHI END,
             DURUM_NOTU = CASE WHEN DURUM = 'SILINECEK'
                               THEN N'Veriler sıfırlandı (' + CONVERT(nvarchar(10), GETDATE(), 104) + N'); silme planı iptal edildi.'
                               ELSE DURUM_NOTU END,
             SILINME_PLANI = NULL, SILINME_ISTEYEN_ADMIN_ID = NULL,
             YEDEK_DOSYA = NULL, YEDEK_TARIHI = NULL, YEDEK_BOYUT = NULL, YEDEK_SILINME_PLANI = NULL
      WHERE FIRMA_ID = @id AND DURUM <> 'SILINDI';
      SELECT CASE WHEN @eski = 'SILINECEK' AND @@ROWCOUNT > 0 THEN 1 ELSE 0 END AS AKTIF;`);
    return { aktifeDondu: Number(res.recordset[0]?.AKTIF) === 1 };
  }

  /** Firmanın mobil cari erişimleri (firma veritabanındaki cari kart numaralarına bağlı). Tablo kurulu değilse 0. */
  public static async mobilErisimSayisi(firmaId: number): Promise<number> {
    const pool = await getAdminPool();
    const res = await pool.request().input("id", sql.Int, firmaId).query(`
      IF OBJECT_ID('dbo.ADM_MOBIL_ERISIM') IS NULL SELECT 0 AS N
      ELSE EXEC sp_executesql N'SELECT COUNT(*) AS N FROM dbo.ADM_MOBIL_ERISIM WHERE FIRMA_ID = @id', N'@id INT', @id = @id;`);
    return Number(res.recordset[0]?.N) || 0;
  }

  /**
   * Sıfırlamada firmanın mobil cari erişimleri silinir: eski cari kart numaralarına bağlıdır, yeni açılan bir cari aynı numarayı alınca
   * başka kişinin bakiyesi görünürdü. Mobil kullanıcının kendisi (başka firmalara erişimi olabilir) silinmez.
   */
  public static async mobilErisimleriSil(firmaId: number): Promise<number> {
    const pool = await getAdminPool();
    const res = await pool.request().input("id", sql.Int, firmaId).query(`
      IF OBJECT_ID('dbo.ADM_MOBIL_ERISIM') IS NULL SELECT 0 AS N
      ELSE EXEC sp_executesql N'DELETE FROM dbo.ADM_MOBIL_ERISIM WHERE FIRMA_ID = @id; SELECT @@ROWCOUNT AS N', N'@id INT', @id = @id;`);
    return Number(res.recordset[0]?.N) || 0;
  }

  /** Bekleme süresi dolmuş silme istekleri. */
  public static async suresiDolanSilmeler(): Promise<SilinecekFirma[]> {
    const pool = await getAdminPool();
    const res = await pool.request().query(`
      SELECT FIRMA_ID, FIRMA_KODU, DB_SERVER, DB_NAME, DB_USER, SILINME_PLANI, YEDEK_DOSYA FROM dbo.ADM_FIRMA
      WHERE DURUM = 'SILINECEK' AND SILINME_PLANI IS NOT NULL AND SILINME_PLANI <= GETDATE()
      ORDER BY SILINME_PLANI`);
    return res.recordset.map((r: any) => ({
      firmaId: r.FIRMA_ID,
      firmaKodu: r.FIRMA_KODU,
      dbServer: r.DB_SERVER,
      dbName: r.DB_NAME,
      dbUser: r.DB_USER ?? null,
      silinmePlani: r.SILINME_PLANI,
      yedekDosya: r.YEDEK_DOSYA ?? null,
    }));
  }

  /**
   * Veritabanı kaldırıldıktan sonra: durum SILINDI, son yedek dosyası saklanır (+gun gün), şifre unutulur ve
   * eşleşme anahtarı serbest bırakılır (aynı veritabanı adı yeniden kullanılabilsin).
   */
  public static async silindiIsaretle(firmaId: number, sonYedek: string | null, boyut: number | null, gun: number): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("dosya", sql.NVarChar(400), sonYedek)
      .input("boyut", sql.BigInt, boyut)
      .input("gun", sql.Int, gun)
      .query(`
        UPDATE dbo.ADM_FIRMA SET DURUM = 'SILINDI', DURUM_TARIHI = GETDATE(), DURUM_NOTU = N'Veritabanı kalıcı olarak silindi.',
               SILINDI_TARIHI = GETDATE(), SILINME_PLANI = NULL,
               YEDEK_DOSYA = @dosya, YEDEK_BOYUT = @boyut, YEDEK_TARIHI = CASE WHEN @dosya IS NULL THEN YEDEK_TARIHI ELSE GETDATE() END,
               YEDEK_SILINME_PLANI = CASE WHEN @dosya IS NULL THEN NULL ELSE DATEADD(DAY, @gun, GETDATE()) END,
               DB_SIFRE_ENC = NULL,
               DB_ANAHTAR = 'silindi:' + CAST(FIRMA_ID AS varchar(20)) + ':' + DB_ANAHTAR
        WHERE FIRMA_ID = @id AND DURUM = 'SILINECEK'`);
  }

  /** Saklama süresi dolmuş, silinmiş firmaların son yedekleri. */
  public static async suresiDolanYedekler(): Promise<{ firmaId: number; firmaKodu: string; yedekDosya: string }[]> {
    const pool = await getAdminPool();
    const res = await pool.request().query(`
      SELECT FIRMA_ID, FIRMA_KODU, YEDEK_DOSYA FROM dbo.ADM_FIRMA
      WHERE DURUM = 'SILINDI' AND YEDEK_DOSYA IS NOT NULL AND YEDEK_SILINME_PLANI IS NOT NULL AND YEDEK_SILINME_PLANI <= GETDATE()`);
    return res.recordset.map((r: any) => ({ firmaId: r.FIRMA_ID, firmaKodu: r.FIRMA_KODU, yedekDosya: r.YEDEK_DOSYA }));
  }

  public static async yedekKaydiniTemizle(firmaId: number): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, firmaId)
      .query(`UPDATE dbo.ADM_FIRMA SET YEDEK_DOSYA = NULL, YEDEK_BOYUT = NULL, YEDEK_SILINME_PLANI = NULL WHERE FIRMA_ID = @id`);
  }

  // ------------------------------------------------------------ İndirme bağlantıları ---

  public static async baglantiEkle(v: {
    tokenHash: string;
    firmaId: number;
    tur: "KURULUM" | "YEDEK";
    dakika: number;
    adminId: number | null;
  }): Promise<Date> {
    const pool = await getAdminPool();
    const res = await pool
      .request()
      .input("hash", sql.Char(64), v.tokenHash)
      .input("firmaId", sql.Int, v.firmaId)
      .input("tur", sql.VarChar(10), v.tur)
      .input("dakika", sql.Int, v.dakika)
      .input("adminId", sql.Int, v.adminId)
      .query(`
        INSERT INTO dbo.ADM_INDIRME_BAGLANTISI (TOKEN_HASH, FIRMA_ID, TUR, SON_GECERLILIK, OLUSTURAN_ADMIN_ID)
        OUTPUT INSERTED.SON_GECERLILIK
        VALUES (@hash, @firmaId, @tur, DATEADD(MINUTE, @dakika, GETDATE()), @adminId)`);
    return res.recordset[0].SON_GECERLILIK;
  }

  /** Geçerli (süresi dolmamış, iptal edilmemiş) bağlantı; kullanım sayısını artırır. */
  public static async baglantiKullan(tokenHash: string): Promise<{ firmaId: number; tur: "KURULUM" | "YEDEK" } | null> {
    const pool = await getAdminPool();
    const res = await pool.request().input("hash", sql.Char(64), tokenHash).query(`
      UPDATE dbo.ADM_INDIRME_BAGLANTISI SET KULLANIM_SAYISI = KULLANIM_SAYISI + 1, SON_KULLANIM = GETDATE()
      OUTPUT INSERTED.FIRMA_ID, INSERTED.TUR
      WHERE TOKEN_HASH = @hash AND IPTAL = 0 AND SON_GECERLILIK > GETDATE()`);
    const r = res.recordset[0];
    return r ? { firmaId: r.FIRMA_ID, tur: r.TUR } : null;
  }
}

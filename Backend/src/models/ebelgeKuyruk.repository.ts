import { hazirlikKumesi } from "../config/semaOnbellegi.js";
import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { DbContext, EbelgeSqlRepository } from "./ebelgeSql.repository.js";

/**
 * e-Belge gönderim kuyruğu (docs/EBELGE_KUYRUK_YOL_HARITASI.md). Her firma veritabanında ayrı tablo;
 * arka plan işi buradaki satırları sırayla işler. Kullanıcı kuyruğu görmez — giden kutusu durumu yeter.
 */
export type KuyrukIslem = "GONDER" | "ONAY" | "IPTAL" | "MAIL";
export type KuyrukDurum = "BEKLIYOR" | "ISLENIYOR" | "TAMAM" | "BASARISIZ";

export interface KuyrukKaydi {
  id: number;
  uuid: string;
  belgeTuru: string;
  islem: KuyrukIslem;
  durum: KuyrukDurum;
  deneme: number;
  veri: any;
  kullanici: string;
  olusturma: Date;
  sonGonderim: Date | null;
  /** İş açılalı geçen saniye, SQL saatiyle. Yukarıdaki tarihler GETDATE'tir; sürücü UTC sayıp okuduğu için 3 saat ileridedir */
  gecenSn?: number;
  /** Son gönderim denemesinden beri geçen saniye; hiç denenmediyse null */
  gonderimSn?: number | null;
}

/** Bu süreden uzun ISLENIYOR kalan satır (süreç çöktü) yeniden alınır; ICE çağrıları en çok 120 sn sürer */
const KILIT_DAKIKA = 10;

const satirdan = (r: any): KuyrukKaydi => {
  let veri: any = {};
  try {
    veri = r.VERI ? JSON.parse(r.VERI) : {};
  } catch {
    veri = {};
  }
  return {
    id: Number(r.ID),
    uuid: r.UUID,
    belgeTuru: r.BELGE_TURU,
    islem: r.ISLEM,
    durum: r.DURUM,
    deneme: Number(r.DENEME) || 0,
    veri,
    kullanici: r.KULLANICI || "kuyruk",
    olusturma: new Date(r.OLUSTURMA_TARIHI),
    sonGonderim: r.SON_GONDERIM ? new Date(r.SON_GONDERIM) : null,
    gecenSn: r.GECEN_SN == null ? undefined : Number(r.GECEN_SN),
    gonderimSn: r.GONDERIM_SN == null ? null : Number(r.GONDERIM_SN),
  };
};

export class EbelgeKuyrukRepository {
  private static hazirAnahtarlar = hazirlikKumesi();

  private static async tabloKur(pool: sql.ConnectionPool): Promise<void> {
    const cfg = (pool as any).config || {};
    const anahtar = `${cfg.server ?? ""}:${cfg.database ?? ""}`.toLowerCase();
    if (this.hazirAnahtarlar.has(anahtar)) return;
    await pool.request().batch(`
      IF OBJECT_ID('dbo.TODVZ_EBELGE_KUYRUK', 'U') IS NULL
      BEGIN
        CREATE TABLE [dbo].[TODVZ_EBELGE_KUYRUK] (
          [ID] BIGINT IDENTITY(1,1) NOT NULL,
          [UUID] VARCHAR(60) NOT NULL,
          [BELGE_TURU] VARCHAR(20) NOT NULL,
          [ISLEM] VARCHAR(10) NOT NULL,
          [DURUM] VARCHAR(12) NOT NULL DEFAULT 'BEKLIYOR',
          [DENEME] INT NOT NULL DEFAULT 0,
          [SONRAKI_ISLEM] DATETIME NOT NULL DEFAULT GETDATE(),
          [KILIT_TARIHI] DATETIME NULL,
          [SON_GONDERIM] DATETIME NULL,
          [VERI] NVARCHAR(MAX) NULL,
          [SON_MESAJ] NVARCHAR(1000) NULL,
          [KULLANICI] NVARCHAR(50) NULL,
          [OLUSTURMA_TARIHI] DATETIME NOT NULL DEFAULT GETDATE(),
          [GUNCELLEME_TARIHI] DATETIME NULL,
          CONSTRAINT [PK_TODVZ_EBELGE_KUYRUK] PRIMARY KEY CLUSTERED ([ID] ASC)
        );
        CREATE INDEX [IX_TODVZ_EBELGE_KUYRUK_SIRA] ON [dbo].[TODVZ_EBELGE_KUYRUK] ([DURUM], [SONRAKI_ISLEM]);
        CREATE INDEX [IX_TODVZ_EBELGE_KUYRUK_UUID] ON [dbo].[TODVZ_EBELGE_KUYRUK] ([UUID]);
      END
    `);
    this.hazirAnahtarlar.add(anahtar);
  }

  /** e-Belge tablolarıyla birlikte (giden tablosu da gerekir) kuyruk tablosunu hazırlar */
  private static async havuz(ctx?: DbContext): Promise<sql.ConnectionPool> {
    const pool = await EbelgeSqlRepository.havuzAl(ctx);
    await this.tabloKur(pool);
    return pool;
  }

  /** Arka plan işi için: tablo yoksa kurmadan false döner (e-Belge kullanmayan firmaya tablo açılmaz) */
  public static async tabloVarMi(ctx?: DbContext): Promise<boolean> {
    const pool = await getDbPool(ctx?.dbServer, ctx?.dbName);
    const r = await pool.request().query(`SELECT OBJECT_ID('dbo.TODVZ_EBELGE_KUYRUK', 'U') AS O`);
    return r.recordset[0]?.O != null;
  }

  /** Arka plan işi için: bekleyen ya da işlenen (zamanı gelmemiş dahil) iş var mı */
  public static async bekleyenVarMi(ctx?: DbContext): Promise<boolean> {
    const pool = await this.havuz(ctx);
    const r = await pool.request().query(`
      SELECT CASE WHEN EXISTS (SELECT 1 FROM [dbo].[TODVZ_EBELGE_KUYRUK] WHERE [DURUM] IN ('BEKLIYOR', 'ISLENIYOR'))
        THEN 1 ELSE 0 END AS [VAR]
    `);
    return r.recordset[0]?.VAR === 1;
  }

  public static async ekle(
    is: { uuid: string; belgeTuru: string; islem: KuyrukIslem; veri?: any; kullanici: string; sonrakiSn?: number },
    ctx?: DbContext
  ): Promise<number> {
    const pool = await this.havuz(ctx);
    const r = await pool
      .request()
      .input("uuid", sql.VarChar(60), is.uuid)
      .input("tur", sql.VarChar(20), is.belgeTuru)
      .input("islem", sql.VarChar(10), is.islem)
      .input("veri", sql.NVarChar(sql.MAX), JSON.stringify(is.veri ?? {}))
      .input("kullanici", sql.NVarChar(50), is.kullanici.slice(0, 50))
      .input("sn", sql.Int, is.sonrakiSn ?? 0).query(`
        INSERT INTO [dbo].[TODVZ_EBELGE_KUYRUK] ([UUID], [BELGE_TURU], [ISLEM], [VERI], [KULLANICI], [SONRAKI_ISLEM])
        OUTPUT inserted.[ID]
        VALUES (@uuid, @tur, @islem, @veri, @kullanici, DATEADD(second, @sn, GETDATE()))
      `);
    return Number(r.recordset[0].ID);
  }

  /**
   * Sırası gelmiş işleri atomik olarak alır (ISLENIYOR yapar). READPAST: başka bir süreç aynı satırı
   * alamaz. Süreç çökmüşse KILIT_DAKIKA sonra satır yeniden alınabilir hale gelir.
   */
  public static async al(adet: number, ctx?: DbContext, id?: number): Promise<KuyrukKaydi[]> {
    const pool = await this.havuz(ctx);
    // Kimliği verilen iş (az önce yazılan, toplu gönderim) yalnız kendi satırından aranır (birincil anahtar): "@id IS NULL OR ID = @id"
    // biçiminde plan sıra dizinini tarıyordu; aynı anda tarayan başka sorgunun UPDLOCK'u satırı tutunca READPAST onu atlıyor, iş
    // sahiplenilemiyor, belge KUYRUKTA kalıp seri "sonuç alınamadı" diye duruyordu (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md T3)
    const kimlik = id == null ? "" : "[ID] = @id AND ";
    const r = await pool
      .request()
      .input("adet", sql.Int, adet)
      .input("id", sql.BigInt, id ?? null)
      .input("kilit", sql.Int, KILIT_DAKIKA).query(`
        ;WITH sira AS (
          SELECT TOP (@adet) * FROM [dbo].[TODVZ_EBELGE_KUYRUK] WITH (ROWLOCK, UPDLOCK, READPAST)
          WHERE ${kimlik}(([DURUM] = 'BEKLIYOR' AND [SONRAKI_ISLEM] <= GETDATE())
              OR ([DURUM] = 'ISLENIYOR' AND [KILIT_TARIHI] < DATEADD(minute, -@kilit, GETDATE())))
          ORDER BY [SONRAKI_ISLEM], [ID]
        )
        UPDATE sira SET [DURUM] = 'ISLENIYOR', [KILIT_TARIHI] = GETDATE(), [GUNCELLEME_TARIHI] = GETDATE()
        OUTPUT inserted.*, DATEDIFF(second, inserted.[OLUSTURMA_TARIHI], GETDATE()) AS GECEN_SN,
               DATEDIFF(second, inserted.[SON_GONDERIM], GETDATE()) AS GONDERIM_SN
      `);
    return r.recordset.map(satirdan);
  }

  /**
   * Toplu gönderimde sonucu alınamamış belgenin bekleyen GONDER işini zamanını beklemeden alır (docs/NUMARA_BOSLUGU_VE_ASKIDAKI_BELGE.md
   * T3). Arka plan turu ya da başka süreç işi tutuyorsa (ISLENIYOR, kilidi taze) null: o işler.
   */
  public static async uuidIsiniAl(uuid: string, ctx?: DbContext): Promise<KuyrukKaydi | null> {
    const pool = await this.havuz(ctx);
    const r = await pool
      .request()
      .input("uuid", sql.VarChar(60), uuid)
      .input("kilit", sql.Int, KILIT_DAKIKA).query(`
        ;WITH sira AS (
          SELECT TOP (1) * FROM [dbo].[TODVZ_EBELGE_KUYRUK] WITH (ROWLOCK, UPDLOCK, READPAST)
          WHERE [UUID] = @uuid AND [ISLEM] = 'GONDER'
            AND ([DURUM] = 'BEKLIYOR' OR ([DURUM] = 'ISLENIYOR' AND [KILIT_TARIHI] < DATEADD(minute, -@kilit, GETDATE())))
          ORDER BY [ID] DESC
        )
        UPDATE sira SET [DURUM] = 'ISLENIYOR', [KILIT_TARIHI] = GETDATE(), [GUNCELLEME_TARIHI] = GETDATE()
        OUTPUT inserted.*, DATEDIFF(second, inserted.[OLUSTURMA_TARIHI], GETDATE()) AS GECEN_SN,
               DATEDIFF(second, inserted.[SON_GONDERIM], GETDATE()) AS GONDERIM_SN
      `);
    return r.recordset[0] ? satirdan(r.recordset[0]) : null;
  }

  /** Giden kaydının yaşı (saniye), SQL saatiyle: OLUSTURMA_TARIHI GETDATE'tir, sürücü UTC sayıp 3 saat ileri okur (T1). Kayıt yoksa null */
  public static async gidenYasiSn(uuid: string, ctx?: DbContext): Promise<number | null> {
    const pool = await this.havuz(ctx);
    const r = await pool.request().input("uuid", sql.VarChar(60), uuid)
      .query(`SELECT TOP 1 DATEDIFF(second, [OLUSTURMA_TARIHI], GETDATE()) AS SN FROM [dbo].[TODVZ_EBELGE_GIDEN] WHERE [UUID] = @uuid`);
    const sn = r.recordset[0]?.SN;
    return sn == null ? null : Number(sn);
  }

  public static async bitir(id: number, durum: "TAMAM" | "BASARISIZ", mesaj: string, ctx?: DbContext): Promise<void> {
    const pool = await this.havuz(ctx);
    await pool
      .request()
      .input("id", sql.BigInt, id)
      .input("durum", sql.VarChar(12), durum)
      .input("mesaj", sql.NVarChar(1000), mesaj.slice(0, 1000)).query(`
        UPDATE [dbo].[TODVZ_EBELGE_KUYRUK]
        SET [DURUM] = @durum, [SON_MESAJ] = @mesaj, [KILIT_TARIHI] = NULL, [GUNCELLEME_TARIHI] = GETDATE()
        WHERE [ID] = @id
      `);
  }

  public static async ertele(id: number, saniye: number, mesaj: string, ctx?: DbContext): Promise<void> {
    const pool = await this.havuz(ctx);
    await pool
      .request()
      .input("id", sql.BigInt, id)
      .input("sn", sql.Int, saniye)
      .input("mesaj", sql.NVarChar(1000), mesaj.slice(0, 1000)).query(`
        UPDATE [dbo].[TODVZ_EBELGE_KUYRUK]
        SET [DURUM] = 'BEKLIYOR', [SONRAKI_ISLEM] = DATEADD(second, @sn, GETDATE()), [SON_MESAJ] = @mesaj,
            [KILIT_TARIHI] = NULL, [GUNCELLEME_TARIHI] = GETDATE()
        WHERE [ID] = @id
      `);
  }

  /** ICE'ye yazma denemesinden hemen önce: deneme sayısı ve zamanı kalıcı olsun (çökmede de bilinsin) */
  public static async denemeYaz(id: number, ctx?: DbContext): Promise<number> {
    const pool = await this.havuz(ctx);
    const r = await pool.request().input("id", sql.BigInt, id).query(`
      UPDATE [dbo].[TODVZ_EBELGE_KUYRUK]
      SET [DENEME] = [DENEME] + 1, [SON_GONDERIM] = GETDATE(), [GUNCELLEME_TARIHI] = GETDATE()
      OUTPUT inserted.[DENEME]
      WHERE [ID] = @id
    `);
    return Number(r.recordset[0]?.DENEME) || 1;
  }

  /** Belge kesinleşince bekleyen e-posta işleri beklemeden çalışsın */
  public static async bekleyenleriOne(uuid: string, islem: KuyrukIslem, ctx?: DbContext): Promise<void> {
    const pool = await this.havuz(ctx);
    await pool
      .request()
      .input("uuid", sql.VarChar(60), uuid)
      .input("islem", sql.VarChar(10), islem).query(`
        UPDATE [dbo].[TODVZ_EBELGE_KUYRUK] SET [SONRAKI_ISLEM] = GETDATE()
        WHERE [UUID] = @uuid AND [ISLEM] = @islem AND [DURUM] = 'BEKLIYOR'
      `);
  }

  public static async durum(id: number, ctx?: DbContext): Promise<KuyrukDurum | null> {
    const pool = await this.havuz(ctx);
    const r = await pool.request().input("id", sql.BigInt, id).query(`SELECT [DURUM] FROM [dbo].[TODVZ_EBELGE_KUYRUK] WHERE [ID] = @id`);
    return r.recordset[0]?.DURUM ?? null;
  }

  /**
   * Sahipsiz askıdaki giden kayıtları: kuyruk öncesinden kalan ("İşlem sürüyor"da takılanlar) ya da kuyruk
   * satırı yazılamamış olanlar. Hiç kuyruk işi olmayan ve 15 dakikadan eski kayıtlar döner.
   */
  public static async sahipsizler(ctx?: DbContext): Promise<{ uuid: string; belgeTuru: string; durum: string }[]> {
    const pool = await this.havuz(ctx);
    const r = await pool.request().query(`
      SELECT TOP 50 g.[UUID], g.[BELGE_TURU], g.[GONDERIM_DURUMU]
      FROM [dbo].[TODVZ_EBELGE_GIDEN] g
      WHERE g.[GONDERIM_DURUMU] IN ('KUYRUKTA', 'GONDERILIYOR', 'BELIRSIZ', 'ONAYLANIYOR')
        AND ISNULL(g.[GONDERIM_TARIHI], g.[OLUSTURMA_TARIHI]) < DATEADD(minute, -15, GETDATE())
        AND NOT EXISTS (SELECT 1 FROM [dbo].[TODVZ_EBELGE_KUYRUK] k
                        WHERE k.[UUID] = g.[UUID] AND k.[ISLEM] IN ('GONDER', 'ONAY'))
      ORDER BY g.[OLUSTURMA_TARIHI]
    `);
    return r.recordset.map((x: any) => ({ uuid: x.UUID, belgeTuru: x.BELGE_TURU, durum: x.GONDERIM_DURUMU }));
  }

  /** Uzun süredir değişmeyen bitmiş işler temizlenir (tablo şişmesin) */
  public static async temizle(ctx?: DbContext): Promise<void> {
    const pool = await this.havuz(ctx);
    await pool.request().query(`
      DELETE FROM [dbo].[TODVZ_EBELGE_KUYRUK]
      WHERE [DURUM] IN ('TAMAM', 'BASARISIZ') AND ISNULL([GUNCELLEME_TARIHI], [OLUSTURMA_TARIHI]) < DATEADD(day, -90, GETDATE())
    `).catch((e) => logger.warn("e-Belge kuyruk temizliği yapılamadı:", e));
  }
}

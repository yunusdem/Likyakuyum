import sql from "mssql";
import { getAdminPool } from "../../config/adminDb.config.js";

/**
 * Yıl sonu devri — merkez kayıtları (ADM_DEVIR, Backend/migrations-admin/006_devir.sql; docs/DEVIR_YOL_HARITASI.md).
 * Yeni yıl ayrı bir ADM_FIRMA kaydıdır (K7): eski kaydın kopyası (aynı müşteri no, veritabanı girişi, lisans, modüller, kullanıcılar, POS
 * ve mobil ayarı). Adres / anahtar kayıtları (pano anahtarı, mobil erişim) geçiş anında (K23) yeni yıla taşınır: adresler değişmez.
 */

export type DevirDurum = "CALISIYOR" | "TAMAM" | "HATA" | "GERI_ALINDI";

export interface DevirKaydi {
  devirId: number;
  kaynakFirmaId: number;
  hedefFirmaId: number | null;
  esDevirId: number | null;
  eskiYil: number;
  yeniYil: number;
  hedefDbName: string;
  hedefFirmaKodu: string;
  kesim: Date;
  gecisZamani: Date;
  gecisYapildi: Date | null;
  durum: DevirDurum;
  secenekler: any;
  rapor: any;
  yedekDosyasi: string | null;
  yapan: string | null;
  baslangic: Date;
  bitis: Date | null;
  sonYenileme: Date | null;
  hata: string | null;
  geriAlmaYedegi: string | null;
  geriAlindi: Date | null;
}

const json = (v: unknown): any => {
  if (v == null || v === "") return null;
  try {
    return JSON.parse(String(v));
  } catch {
    return null;
  }
};

const satirdan = (r: any): DevirKaydi => ({
  devirId: r.DEVIR_ID,
  kaynakFirmaId: r.KAYNAK_FIRMA_ID,
  hedefFirmaId: r.HEDEF_FIRMA_ID ?? null,
  esDevirId: r.ES_DEVIR_ID ?? null,
  eskiYil: r.ESKI_YIL,
  yeniYil: r.YENI_YIL,
  hedefDbName: r.HEDEF_DB_NAME,
  hedefFirmaKodu: r.HEDEF_FIRMA_KODU,
  kesim: r.KESIM,
  gecisZamani: r.GECIS_ZAMANI,
  gecisYapildi: r.GECIS_YAPILDI ?? null,
  durum: r.DURUM,
  secenekler: json(r.SECENEKLER),
  rapor: json(r.RAPOR),
  yedekDosyasi: r.YEDEK_DOSYASI ?? null,
  yapan: r.YAPAN ?? null,
  baslangic: r.BASLANGIC,
  bitis: r.BITIS ?? null,
  sonYenileme: r.SON_YENILEME ?? null,
  hata: r.HATA ?? null,
  geriAlmaYedegi: r.GERI_ALMA_YEDEGI ?? null,
  geriAlindi: r.GERI_ALINDI ?? null,
});

/** Tablo sürümle gelen göçle kurulur; kurulmadan önce devir ekranı "kurulu değil" der, çözücüler sessizce atlar. */
let tabloVar: boolean | null = null;
let tabloBakildi = 0;

/** Geçerli devir: iş sürüyor ya da tamamlandı (yeni yıl açık). Bir firmanın aynı anda tek geçerli devri olur. */
const GECERLI = `DURUM IN ('CALISIYOR','TAMAM')`;

export interface YeniYilFirmasi {
  firmaKodu: string;
  dbName: string;
  dbAnahtar: string;
}

export class DevirSqlRepository {
  public static async tabloVarMi(): Promise<boolean> {
    if (tabloVar === true) return true;
    if (tabloVar === false && Date.now() - tabloBakildi < 60_000) return false;
    const pool = await getAdminPool();
    const r = await pool.request().query(`SELECT CASE WHEN OBJECT_ID('dbo.ADM_DEVIR') IS NULL THEN 0 ELSE 1 END AS VAR`);
    tabloVar = Number(r.recordset[0]?.VAR) === 1;
    tabloBakildi = Date.now();
    return tabloVar;
  }

  public static async getir(devirId: number): Promise<DevirKaydi | null> {
    const pool = await getAdminPool();
    const r = await pool.request().input("id", sql.Int, devirId).query(`SELECT * FROM dbo.ADM_DEVIR WHERE DEVIR_ID = @id`);
    return r.recordset[0] ? satirdan(r.recordset[0]) : null;
  }

  /** Firmanın (eski yıl olarak) geçerli devri */
  public static async kaynaktanGecerli(kaynakFirmaId: number): Promise<DevirKaydi | null> {
    if (!(await this.tabloVarMi())) return null;
    const pool = await getAdminPool();
    const r = await pool
      .request()
      .input("id", sql.Int, kaynakFirmaId)
      .query(`SELECT TOP 1 * FROM dbo.ADM_DEVIR WHERE KAYNAK_FIRMA_ID = @id AND ${GECERLI} ORDER BY DEVIR_ID DESC`);
    return r.recordset[0] ? satirdan(r.recordset[0]) : null;
  }

  /** Firma bir devirle açılmış yeni yıl mı: onu açan geçerli devir */
  public static async hedeftenGecerli(hedefFirmaId: number): Promise<DevirKaydi | null> {
    if (!(await this.tabloVarMi())) return null;
    const pool = await getAdminPool();
    const r = await pool
      .request()
      .input("id", sql.Int, hedefFirmaId)
      .query(`SELECT TOP 1 * FROM dbo.ADM_DEVIR WHERE HEDEF_FIRMA_ID = @id AND ${GECERLI} ORDER BY DEVIR_ID DESC`);
    return r.recordset[0] ? satirdan(r.recordset[0]) : null;
  }

  /** Firmanın (kaynak ya da hedef olarak) son devirleri — ekrandaki geçmiş için */
  public static async gecmis(firmaId: number, adet = 10): Promise<DevirKaydi[]> {
    if (!(await this.tabloVarMi())) return [];
    const pool = await getAdminPool();
    const r = await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("n", sql.Int, adet)
      .query(`SELECT TOP (@n) * FROM dbo.ADM_DEVIR WHERE KAYNAK_FIRMA_ID = @id OR HEDEF_FIRMA_ID = @id ORDER BY DEVIR_ID DESC`);
    return r.recordset.map(satirdan);
  }

  /**
   * Devri başlatır (CALISIYOR). Aynı firmanın geçerli bir devri varsa (yarışta da) eklemez: kilitli okuma + ekleme tek işlemde.
   * Dönen null: firmada geçerli devir zaten var.
   */
  public static async baslat(d: {
    kaynakFirmaId: number;
    eskiYil: number;
    yeniYil: number;
    hedefDbName: string;
    hedefFirmaKodu: string;
    kesim: Date;
    gecisZamani: Date;
    secenekler: unknown;
    yapan: string;
  }): Promise<number | null> {
    const pool = await getAdminPool();
    const tx = new sql.Transaction(pool);
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      const r = await new sql.Request(tx)
        .input("kaynak", sql.Int, d.kaynakFirmaId)
        .input("eski", sql.Int, d.eskiYil)
        .input("yeni", sql.Int, d.yeniYil)
        .input("db", sql.NVarChar(128), d.hedefDbName)
        .input("kod", sql.VarChar(20), d.hedefFirmaKodu)
        .input("kesim", sql.DateTime, d.kesim)
        .input("gecis", sql.DateTime, d.gecisZamani)
        .input("secenek", sql.NVarChar(sql.MAX), JSON.stringify(d.secenekler ?? null))
        .input("yapan", sql.NVarChar(100), d.yapan.slice(0, 100))
        .query(`
          IF EXISTS (SELECT 1 FROM dbo.ADM_DEVIR WITH (UPDLOCK, HOLDLOCK) WHERE KAYNAK_FIRMA_ID = @kaynak AND ${GECERLI})
            SELECT CAST(NULL AS INT) AS DEVIR_ID;
          ELSE
          BEGIN
            INSERT INTO dbo.ADM_DEVIR (KAYNAK_FIRMA_ID, ESKI_YIL, YENI_YIL, HEDEF_DB_NAME, HEDEF_FIRMA_KODU, KESIM, GECIS_ZAMANI, DURUM, SECENEKLER, YAPAN, SON_SINYAL)
            VALUES (@kaynak, @eski, @yeni, @db, @kod, @kesim, @gecis, 'CALISIYOR', @secenek, @yapan, GETUTCDATE());
            SELECT CAST(SCOPE_IDENTITY() AS INT) AS DEVIR_ID;
          END`);
      await tx.commit();
      return r.recordset[0]?.DEVIR_ID ?? null;
    } catch (err) {
      await tx.rollback().catch(() => undefined);
      throw err;
    }
  }

  public static async esle(devirId: number, esDevirId: number): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("a", sql.Int, devirId)
      .input("b", sql.Int, esDevirId)
      .query(`UPDATE dbo.ADM_DEVIR SET ES_DEVIR_ID = @b WHERE DEVIR_ID = @a; UPDATE dbo.ADM_DEVIR SET ES_DEVIR_ID = @a WHERE DEVIR_ID = @b;`);
  }

  public static async guncelle(
    devirId: number,
    a: Partial<{
      hedefFirmaId: number | null;
      durum: DevirDurum;
      rapor: unknown;
      secenekler: unknown;
      yedekDosyasi: string | null;
      bitis: boolean;
      sonYenileme: boolean;
      hata: string | null;
      geriAlmaYedegi: string | null;
      geriAlindi: boolean;
      gecisYapildi: Date | null;
      kesim: Date;
    }>
  ): Promise<void> {
    const pool = await getAdminPool();
    const req = pool.request().input("id", sql.Int, devirId);
    const set: string[] = [];
    const ekle = (kolon: string, ad: string, tip: any, deger: unknown) => {
      req.input(ad, tip, deger);
      set.push(`${kolon} = @${ad}`);
    };
    if (a.hedefFirmaId !== undefined) ekle("HEDEF_FIRMA_ID", "hedef", sql.Int, a.hedefFirmaId);
    if (a.durum !== undefined) ekle("DURUM", "durum", sql.VarChar(12), a.durum);
    if (a.rapor !== undefined) ekle("RAPOR", "rapor", sql.NVarChar(sql.MAX), JSON.stringify(a.rapor));
    if (a.secenekler !== undefined) ekle("SECENEKLER", "secenek", sql.NVarChar(sql.MAX), JSON.stringify(a.secenekler));
    if (a.yedekDosyasi !== undefined) ekle("YEDEK_DOSYASI", "yedek", sql.NVarChar(400), a.yedekDosyasi);
    if (a.hata !== undefined) ekle("HATA", "hata", sql.NVarChar(2000), a.hata == null ? null : String(a.hata).slice(0, 2000));
    if (a.geriAlmaYedegi !== undefined) ekle("GERI_ALMA_YEDEGI", "gyedek", sql.NVarChar(400), a.geriAlmaYedegi);
    if (a.gecisYapildi !== undefined) ekle("GECIS_YAPILDI", "gecis", sql.DateTime, a.gecisYapildi);
    if (a.kesim !== undefined) ekle("KESIM", "kesim", sql.DateTime, a.kesim);
    if (a.bitis) set.push("BITIS = GETUTCDATE()");
    if (a.sonYenileme) set.push("SON_YENILEME = GETUTCDATE()");
    if (a.geriAlindi) set.push("GERI_ALINDI = GETUTCDATE()");
    if (!set.length) return;
    await req.query(`UPDATE dbo.ADM_DEVIR SET ${set.join(", ")} WHERE DEVIR_ID = @id`);
  }

  /** Süren işin canlılık işareti (dakikada bir): başka bir süreç (ikinci sunucu) bu kaydı yarım kalmış saymaz */
  public static async sinyal(devirIdler: number[]): Promise<void> {
    const idler = devirIdler.filter((x) => Number.isInteger(x) && x > 0).join(",");
    if (!idler) return;
    const pool = await getAdminPool();
    await pool.request().query(`UPDATE dbo.ADM_DEVIR SET SON_SINYAL = GETUTCDATE() WHERE DURUM = 'CALISIYOR' AND DEVIR_ID IN (${idler})`);
  }

  /**
   * Yarıda kalmış (CALISIYOR) devirler: iş bellekte yürüdüğü için devam edemez. Canlılık işareti `dakika` dakikadır yazılmamışsa (iş
   * süreci kapanmış; hangi sunucu olursa olsun) yarım sayılır. Motor yarım kalan yeni veritabanını siler; burada yalnız listelenir.
   */
  public static async yarimKalanlar(dakika = 10): Promise<DevirKaydi[]> {
    if (!(await this.tabloVarMi())) return [];
    const pool = await getAdminPool();
    const r = await pool
      .request()
      .input("dk", sql.Int, dakika)
      .query(`SELECT * FROM dbo.ADM_DEVIR WHERE DURUM = 'CALISIYOR' AND ISNULL(SON_SINYAL, BASLANGIC) < DATEADD(minute, -@dk, GETUTCDATE())`);
    return r.recordset.map(satirdan);
  }

  /** Geçiş anı gelmiş, adres / anahtar kayıtları henüz taşınmamış devirler (K23) */
  public static async gecisiGelenler(): Promise<DevirKaydi[]> {
    if (!(await this.tabloVarMi())) return [];
    const pool = await getAdminPool();
    const r = await pool
      .request()
      .query(`SELECT * FROM dbo.ADM_DEVIR WHERE DURUM = 'TAMAM' AND GECIS_YAPILDI IS NULL AND HEDEF_FIRMA_ID IS NOT NULL AND GECIS_ZAMANI <= GETUTCDATE()`);
    return r.recordset.map(satirdan);
  }

  /** Müşteri numarasının firmalarından her birinin geçerli devri (giriş listesi, hatırlatma) */
  public static async musteriDevirleri(firmaIdler: number[]): Promise<DevirKaydi[]> {
    if (!firmaIdler.length || !(await this.tabloVarMi())) return [];
    const pool = await getAdminPool();
    const idler = firmaIdler.filter((x) => Number.isInteger(x) && x > 0).join(",");
    if (!idler) return [];
    const r = await pool
      .request()
      .query(`SELECT * FROM dbo.ADM_DEVIR WHERE ${GECERLI} AND (KAYNAK_FIRMA_ID IN (${idler}) OR HEDEF_FIRMA_ID IN (${idler}))`);
    return r.recordset.map(satirdan);
  }

  /** Bütün geçerli devirlerin kaynak firmaları (admin firma listesinde "devredildi / devir bekliyor" işareti) */
  public static async gecerliKaynaklar(): Promise<Map<number, DevirKaydi>> {
    const m = new Map<number, DevirKaydi>();
    if (!(await this.tabloVarMi())) return m;
    const pool = await getAdminPool();
    const r = await pool.request().query(`SELECT * FROM dbo.ADM_DEVIR WHERE ${GECERLI}`);
    for (const x of r.recordset.map(satirdan)) m.set(x.kaynakFirmaId, x);
    return m;
  }

  /** Firma kodu / veritabanı anahtarı başka firmada var mı */
  public static async firmaCakismasi(firmaKodu: string, dbAnahtar: string): Promise<"KOD" | "DB" | null> {
    const pool = await getAdminPool();
    const r = await pool
      .request()
      .input("kod", sql.VarChar(20), firmaKodu)
      .input("anahtar", sql.VarChar(400), dbAnahtar)
      .query(`SELECT (SELECT COUNT(*) FROM dbo.ADM_FIRMA WHERE FIRMA_KODU = @kod) AS KOD,
                     (SELECT COUNT(*) FROM dbo.ADM_FIRMA WHERE DB_ANAHTAR = @anahtar) AS DB`);
    const x = r.recordset[0];
    return x.KOD > 0 ? "KOD" : x.DB > 0 ? "DB" : null;
  }

  /**
   * Yeni yıl firma kaydı (K7): eski kaydın bütün kolonları kopyalanır (yeni kolonlar da kendiliğinden gelir), kod / veritabanı adı / anahtar
   * değişir, durum AKTIF. Lisans, modül ve istisnalar, panel kullanıcıları (aynı şifre özeti), şifre kasası, POS modu ve mobil ayarı
   * kopyalanır. Tek işlem: biri tutmazsa hiçbiri yazılmaz. Yeni firma kimliğini döner.
   */
  public static async yeniYilFirmasiOlustur(kaynakFirmaId: number, y: YeniYilFirmasi, devirId: number): Promise<number> {
    const pool = await getAdminPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const r = await new sql.Request(tx)
        .input("devir", sql.Int, devirId)
        .input("kaynak", sql.Int, kaynakFirmaId)
        .input("kod", sql.VarChar(20), y.firmaKodu)
        .input("db", sql.NVarChar(128), y.dbName)
        .input("anahtar", sql.VarChar(400), y.dbAnahtar)
        .query(`
          SET NOCOUNT ON;
          DECLARE @yeni INT, @kolon NVARCHAR(MAX), @deger NVARCHAR(MAX), @q NVARCHAR(MAX);

          -- Kopyalanmayacak / değişecek kolonlar dışında hepsi aynen gelir
          -- Birleştirme FOR XML ile (STRING_AGG ... WITHIN GROUP eski uyumluluk seviyesinde çalışmaz)
          DECLARE @kolonlar TABLE (SIRA INT, AD SYSNAME, DEGER NVARCHAR(200));
          INSERT INTO @kolonlar (SIRA, AD, DEGER)
          SELECT c.column_id, c.name, CASE c.name
                   WHEN 'FIRMA_KODU' THEN '@kod' WHEN 'DB_NAME' THEN '@db' WHEN 'DB_ANAHTAR' THEN '@anahtar'
                   WHEN 'DURUM' THEN '''AKTIF''' WHEN 'DURUM_NOTU' THEN 'NULL' WHEN 'DURUM_TARIHI' THEN 'GETDATE()'
                   WHEN 'OLUSTURMA_TARIHI' THEN 'GETDATE()' WHEN 'DB_SON_TEST_TARIHI' THEN 'NULL' WHEN 'DB_SON_TEST_SONUCU' THEN 'NULL'
                   ELSE QUOTENAME(c.name) END
          FROM sys.columns c
          WHERE c.object_id = OBJECT_ID('dbo.ADM_FIRMA') AND c.is_identity = 0 AND c.is_computed = 0
            -- Silme planı / haftalık yedek gibi firmanın kendi süreçlerine ait kolonlar yeni yıla geçmez (varsayılanları kalır)
            -- (silme planı, haftalık yedek, kurulum bildirimleri, kullanılmamış e-posta doğrulama bağlantısı)
            AND c.name NOT IN ('SILINME_PLANI','SILINME_ISTEYEN_ADMIN_ID','SILINDI_TARIHI','YEDEK_DOSYA','YEDEK_TARIHI','YEDEK_BOYUT',
                               'YEDEK_SILINME_PLANI','SON_GORULME','BILDIRILEN_SON_YEDEK','BILDIRILEN_YEDEK_HATASI','BILDIRILEN_VT_BOYUT_MB',
                               'BILDIRILEN_LISANS_DURUMU','BILDIRILEN_KILIT_NEDENI','BILDIRILEN_KULLANICI_SAYISI','EPOSTA_TOKEN_HASH','EPOSTA_TOKEN_BITIS',
                               'MASAK_SON_KONTROL');
          SELECT @kolon = STUFF((SELECT N', ' + QUOTENAME(AD) FROM @kolonlar ORDER BY SIRA FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N''),
                 @deger = STUFF((SELECT N', ' + DEGER FROM @kolonlar ORDER BY SIRA FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N'');

          SET @q = N'INSERT INTO dbo.ADM_FIRMA (' + @kolon + N') SELECT ' + @deger + N' FROM dbo.ADM_FIRMA WHERE FIRMA_ID = @kaynak; SELECT @yeni = CAST(SCOPE_IDENTITY() AS INT);';
          EXEC sp_executesql @q, N'@kaynak INT, @kod VARCHAR(20), @db NVARCHAR(128), @anahtar VARCHAR(400), @yeni INT OUTPUT',
               @kaynak = @kaynak, @kod = @kod, @db = @db, @anahtar = @anahtar, @yeni = @yeni OUTPUT;
          IF @yeni IS NULL THROW 50001, N'Yeni yıl firma kaydı açılamadı.', 1;

          -- Firma kimliğiyle bağlı tablolar: kimlik (identity) dışındaki kolonlar, FIRMA_ID yeni firma
          DECLARE @t SYSNAME, @k NVARCHAR(MAX), @v NVARCHAR(MAX), @kosul NVARCHAR(200);
          DECLARE tablolar CURSOR LOCAL FAST_FORWARD FOR
            SELECT t, kosul FROM (VALUES ('ADM_LISANS', N' AND AKTIF = 1'), ('ADM_FIRMA_MODUL', N''), ('ADM_FIRMA_MODUL_ISTISNA', N''),
                                         ('ADM_POS_FIRMA', N''), ('ADM_MOBIL_FIRMA', N'')) x(t, kosul)
            WHERE OBJECT_ID('dbo.' + t) IS NOT NULL;
          OPEN tablolar;
          FETCH NEXT FROM tablolar INTO @t, @kosul;
          WHILE @@FETCH_STATUS = 0
          BEGIN
            SELECT @k = STUFF((SELECT N', ' + QUOTENAME(c.name) FROM sys.columns c
                               WHERE c.object_id = OBJECT_ID('dbo.' + @t) AND c.is_identity = 0 AND c.is_computed = 0
                               ORDER BY c.column_id FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N''),
                   @v = STUFF((SELECT N', ' + CASE WHEN c.name = 'FIRMA_ID' THEN '@yeni' ELSE QUOTENAME(c.name) END FROM sys.columns c
                               WHERE c.object_id = OBJECT_ID('dbo.' + @t) AND c.is_identity = 0 AND c.is_computed = 0
                               ORDER BY c.column_id FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N'');
            SET @q = N'INSERT INTO dbo.' + QUOTENAME(@t) + N' (' + @k + N') SELECT ' + @v + N' FROM dbo.' + QUOTENAME(@t) + N' WHERE FIRMA_ID = @kaynak' + @kosul + N';';
            EXEC sp_executesql @q, N'@kaynak INT, @yeni INT', @kaynak = @kaynak, @yeni = @yeni;
            FETCH NEXT FROM tablolar INTO @t, @kosul;
          END
          CLOSE tablolar; DEALLOCATE tablolar;

          -- Panel kullanıcıları: aynı ad, aynı şifre özeti ve firma veritabanı kimliği (yeni yılda kullanıcı kimlikleri aynıdır)
          SELECT @k = STUFF((SELECT N', ' + QUOTENAME(c.name) FROM sys.columns c
                             WHERE c.object_id = OBJECT_ID('dbo.ADM_KULLANICI') AND c.is_identity = 0 AND c.is_computed = 0
                             ORDER BY c.column_id FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N''),
                 @v = STUFF((SELECT N', ' + CASE c.name WHEN 'FIRMA_ID' THEN '@yeni' WHEN 'SON_GIRIS' THEN 'NULL' WHEN 'HATALI_GIRIS_SAYISI' THEN '0'
                                                       WHEN 'OLUSTURMA_TARIHI' THEN 'GETDATE()' ELSE QUOTENAME(c.name) END FROM sys.columns c
                             WHERE c.object_id = OBJECT_ID('dbo.ADM_KULLANICI') AND c.is_identity = 0 AND c.is_computed = 0
                             ORDER BY c.column_id FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N'');
          SET @q = N'INSERT INTO dbo.ADM_KULLANICI (' + @k + N') SELECT ' + @v + N' FROM dbo.ADM_KULLANICI WHERE FIRMA_ID = @kaynak AND DURUM <> ''SILINDI'';';
          EXEC sp_executesql @q, N'@kaynak INT, @yeni INT', @kaynak = @kaynak, @yeni = @yeni;

          -- Şifre kasası (admin "Şifreler"): yeni kullanıcı kimliğiyle
          IF OBJECT_ID('dbo.ADM_SIFRE_KASASI') IS NOT NULL
            INSERT INTO dbo.ADM_SIFRE_KASASI (TUR, KAYIT_ID, SIFRE_ENC, KAYNAK, GUNCELLEME)
            SELECT 'FIRMA', YK.KULLANICI_ID, S.SIFRE_ENC, S.KAYNAK, S.GUNCELLEME
            FROM dbo.ADM_KULLANICI EK
            JOIN dbo.ADM_SIFRE_KASASI S ON S.TUR = 'FIRMA' AND S.KAYIT_ID = EK.KULLANICI_ID
            JOIN dbo.ADM_KULLANICI YK ON YK.FIRMA_ID = @yeni AND YK.KULLANICI_ADI = EK.KULLANICI_ADI
            WHERE EK.FIRMA_ID = @kaynak;

          -- Aynı işlemde devir kaydına bağlanır: süreç burada kapanırsa yarım kalan devir temizliği bu kaydı da bulur
          UPDATE dbo.ADM_DEVIR SET HEDEF_FIRMA_ID = @yeni WHERE DEVIR_ID = @devir;
          IF @@ROWCOUNT <> 1 THROW 50002, N'Devir kaydı bulunamadı.', 1;

          SELECT @yeni AS FIRMA_ID;`);
      await tx.commit();
      return Number(r.recordset[0].FIRMA_ID);
    } catch (err) {
      await tx.rollback().catch(() => undefined);
      throw err;
    }
  }

  /**
   * Geçiş anı (K23), tek işlemde: devir "geçti" işaretlenir ve anahtarlar taşınır. Başka bir süreç (ikinci sunucu, aynı anda çalışan tur)
   * önce davrandıysa hiçbir şey yapmaz ve null döner. `geriAl`: Devri Geri Al'da tersine (yeni → eski, işaret kalkar).
   */
  public static async gecisYap(devirId: number, eskiFirmaId: number, yeniFirmaId: number, geriAl = false): Promise<{ pano: number; mobil: number } | null> {
    const pool = await getAdminPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const r = await new sql.Request(tx)
        .input("id", sql.Int, devirId)
        .query(
          geriAl
            ? `UPDATE dbo.ADM_DEVIR SET GECIS_YAPILDI = NULL WHERE DEVIR_ID = @id AND GECIS_YAPILDI IS NOT NULL; SELECT @@ROWCOUNT AS N;`
            : `UPDATE dbo.ADM_DEVIR SET GECIS_YAPILDI = GETUTCDATE() WHERE DEVIR_ID = @id AND GECIS_YAPILDI IS NULL AND DURUM = 'TAMAM'; SELECT @@ROWCOUNT AS N;`
        );
      if (Number(r.recordset[0]?.N) !== 1) {
        await tx.rollback();
        return null;
      }
      const t = await this.anahtarlariTasiTx(tx, geriAl ? yeniFirmaId : eskiFirmaId, geriAl ? eskiFirmaId : yeniFirmaId);
      await tx.commit();
      return t;
    } catch (err) {
      await tx.rollback().catch(() => undefined);
      throw err;
    }
  }

  /**
   * Devri Yenile (K24): eski yılda devirden sonra açılıp yeni yıl veritabanına getirilen kullanıcıların panel (merkez) kayıtları. Yeni yıl
   * firmasında aynı adla kullanıcı yoksa aynı şifre özetiyle kopyalanır (şifre kasası da). Kopyalanan sayısını döner.
   */
  public static async kullanicilariGetir(eskiFirmaId: number, yeniFirmaId: number, dbKullaniciIdler: number[]): Promise<number> {
    const idler = [...new Set(dbKullaniciIdler.filter((n) => Number.isInteger(n) && n > 0))].join(",");
    if (!idler) return 0;
    const pool = await getAdminPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      const r = await new sql.Request(tx).input("kaynak", sql.Int, eskiFirmaId).input("yeni", sql.Int, yeniFirmaId).query(`
        SET NOCOUNT ON;
        DECLARE @k NVARCHAR(MAX), @v NVARCHAR(MAX), @q NVARCHAR(MAX), @n INT = 0;
        SELECT @k = STUFF((SELECT N', ' + QUOTENAME(c.name) FROM sys.columns c
                           WHERE c.object_id = OBJECT_ID('dbo.ADM_KULLANICI') AND c.is_identity = 0 AND c.is_computed = 0
                           ORDER BY c.column_id FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N''),
               @v = STUFF((SELECT N', ' + CASE c.name WHEN 'FIRMA_ID' THEN '@yeni' WHEN 'SON_GIRIS' THEN 'NULL' WHEN 'HATALI_GIRIS_SAYISI' THEN '0'
                                                     WHEN 'OLUSTURMA_TARIHI' THEN 'GETDATE()' ELSE 'X.' + QUOTENAME(c.name) END FROM sys.columns c
                           WHERE c.object_id = OBJECT_ID('dbo.ADM_KULLANICI') AND c.is_identity = 0 AND c.is_computed = 0
                           ORDER BY c.column_id FOR XML PATH(''), TYPE).value('.', 'nvarchar(max)'), 1, 2, N'');
        SET @q = N'INSERT INTO dbo.ADM_KULLANICI (' + @k + N') SELECT ' + @v + N' FROM dbo.ADM_KULLANICI X
                   WHERE X.FIRMA_ID = @kaynak AND X.DURUM <> ''SILINDI'' AND X.FIRMA_DB_KULLANICI_ID IN (${idler})
                     AND NOT EXISTS (SELECT 1 FROM dbo.ADM_KULLANICI Y WHERE Y.FIRMA_ID = @yeni AND Y.KULLANICI_ADI = X.KULLANICI_ADI);
                   SET @n = @@ROWCOUNT;';
        EXEC sp_executesql @q, N'@kaynak INT, @yeni INT, @n INT OUTPUT', @kaynak = @kaynak, @yeni = @yeni, @n = @n OUTPUT;
        IF OBJECT_ID('dbo.ADM_SIFRE_KASASI') IS NOT NULL
          INSERT INTO dbo.ADM_SIFRE_KASASI (TUR, KAYIT_ID, SIFRE_ENC, KAYNAK, GUNCELLEME)
          SELECT 'FIRMA', YK.KULLANICI_ID, S.SIFRE_ENC, S.KAYNAK, S.GUNCELLEME
          FROM dbo.ADM_KULLANICI EK
          JOIN dbo.ADM_SIFRE_KASASI S ON S.TUR = 'FIRMA' AND S.KAYIT_ID = EK.KULLANICI_ID
          JOIN dbo.ADM_KULLANICI YK ON YK.FIRMA_ID = @yeni AND YK.KULLANICI_ADI = EK.KULLANICI_ADI
          WHERE EK.FIRMA_ID = @kaynak AND EK.FIRMA_DB_KULLANICI_ID IN (${idler})
            AND NOT EXISTS (SELECT 1 FROM dbo.ADM_SIFRE_KASASI Z WHERE Z.TUR = 'FIRMA' AND Z.KAYIT_ID = YK.KULLANICI_ID);
        SELECT @n AS N;`);
      await tx.commit();
      return Number(r.recordset[0]?.N) || 0;
    } catch (err) {
      await tx.rollback().catch(() => undefined);
      throw err;
    }
  }

  /** Merkezde mobil erişimi olan cari kartlar: yeni yılda silinmez (erişim geçişte yeni yıla taşınır) */
  public static async mobilCariler(firmaId: number): Promise<number[]> {
    const pool = await getAdminPool();
    const r = await pool.request().input("id", sql.Int, firmaId).query(`
      IF OBJECT_ID('dbo.ADM_MOBIL_ERISIM') IS NULL SELECT TOP 0 0 AS C
      ELSE EXEC sp_executesql N'SELECT DISTINCT CARI_KART_ID AS C FROM dbo.ADM_MOBIL_ERISIM WHERE FIRMA_ID = @id', N'@id INT', @id = @id;`);
    return r.recordset.map((x: any) => Number(x.C)).filter((n: number) => n > 0);
  }

  /**
   * Adres / anahtar kayıtlarının firma bağını taşır: pano anahtarları, mobil cari erişimleri. Kayıtlar aynıdır (anahtar, kullanıcı, cari
   * kimliği): yeni yılda kart kimlikleri eski yılla aynıdır. Taşınan satır sayılarını döner.
   */
  private static async anahtarlariTasiTx(tx: sql.Transaction, eskiFirmaId: number, yeniFirmaId: number): Promise<{ pano: number; mobil: number }> {
    {
      const r = await new sql.Request(tx).input("eski", sql.Int, eskiFirmaId).input("yeni", sql.Int, yeniFirmaId).query(`
        SET NOCOUNT ON;
        DECLARE @pano INT = 0, @mobil INT = 0;
        IF OBJECT_ID('dbo.ADM_PANO_ANAHTAR') IS NOT NULL
        BEGIN
          UPDATE dbo.ADM_PANO_ANAHTAR SET FIRMA_ID = @yeni WHERE FIRMA_ID = @eski;
          SET @pano = @@ROWCOUNT;
        END
        IF OBJECT_ID('dbo.ADM_MOBIL_ERISIM') IS NOT NULL
        BEGIN
          -- Kullanıcının yeni yılda zaten erişimi varsa (elle açılmış) eskisi taşınmaz
          UPDATE E SET FIRMA_ID = @yeni FROM dbo.ADM_MOBIL_ERISIM E
          WHERE E.FIRMA_ID = @eski AND NOT EXISTS (SELECT 1 FROM dbo.ADM_MOBIL_ERISIM Y WHERE Y.FIRMA_ID = @yeni AND Y.MOBIL_KULLANICI_ID = E.MOBIL_KULLANICI_ID);
          SET @mobil = @@ROWCOUNT;
        END
        SELECT @pano AS PANO, @mobil AS MOBIL;`);
      return { pano: Number(r.recordset[0].PANO), mobil: Number(r.recordset[0].MOBIL) };
    }
  }

  /**
   * Devri Geri Al / yarım kalan devir: yeni yıl firma kaydını ve kopyalanan bağlı kayıtları siler. Firmaya başka bir kayıt bağlanmışsa
   * (destek konusu, indirme bağlantısı...) silmez: kaydı SILINDI yapar, girişte listelenmez. Dönen: "SILINDI_KAYDI" | "SILINDI_ISARETI".
   */
  public static async yeniYilFirmasiniKaldir(
    hedefFirmaId: number,
    not: string,
    devirSonu?: { devirId: number; durum: "GERI_ALINDI" | "HATA"; hata?: string }
  ): Promise<"SILINDI_KAYDI" | "SILINDI_ISARETI"> {
    const pool = await getAdminPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      // Devir kaydının durumu firma kaydıyla aynı işlemde değişir: biri olup öteki olmazsa devir "TAMAM, hedefsiz" kalır, ne geri alınır ne yenilenirdi
      if (devirSonu)
        await new sql.Request(tx)
          .input("d", sql.Int, devirSonu.devirId)
          .input("durum", sql.VarChar(12), devirSonu.durum)
          .input("hata", sql.NVarChar(2000), devirSonu.hata ? devirSonu.hata.slice(0, 2000) : null)
          .query(`UPDATE dbo.ADM_DEVIR SET DURUM = @durum, HATA = ISNULL(@hata, HATA), BITIS = ISNULL(BITIS, GETUTCDATE()),
                    GERI_ALINDI = CASE WHEN @durum = 'GERI_ALINDI' THEN GETUTCDATE() ELSE GERI_ALINDI END WHERE DEVIR_ID = @d`);
      await new sql.Request(tx).input("id", sql.Int, hedefFirmaId).query(`
        SET NOCOUNT ON;
        UPDATE dbo.ADM_DEVIR SET HEDEF_FIRMA_ID = NULL WHERE HEDEF_FIRMA_ID = @id;
        IF OBJECT_ID('dbo.ADM_SIFRE_KASASI') IS NOT NULL
          DELETE S FROM dbo.ADM_SIFRE_KASASI S JOIN dbo.ADM_KULLANICI K ON K.KULLANICI_ID = S.KAYIT_ID WHERE S.TUR = 'FIRMA' AND K.FIRMA_ID = @id;
        DELETE FROM dbo.ADM_OTURUM WHERE FIRMA_ID = @id OR KULLANICI_ID IN (SELECT KULLANICI_ID FROM dbo.ADM_KULLANICI WHERE FIRMA_ID = @id);
        DELETE FROM dbo.ADM_KULLANICI WHERE FIRMA_ID = @id;
        DELETE FROM dbo.ADM_LISANS WHERE FIRMA_ID = @id;
        DELETE FROM dbo.ADM_FIRMA_MODUL WHERE FIRMA_ID = @id;
        IF OBJECT_ID('dbo.ADM_FIRMA_MODUL_ISTISNA') IS NOT NULL EXEC sp_executesql N'DELETE FROM dbo.ADM_FIRMA_MODUL_ISTISNA WHERE FIRMA_ID = @id', N'@id INT', @id = @id;
        IF OBJECT_ID('dbo.ADM_POS_FIRMA') IS NOT NULL EXEC sp_executesql N'DELETE FROM dbo.ADM_POS_FIRMA WHERE FIRMA_ID = @id', N'@id INT', @id = @id;
        IF OBJECT_ID('dbo.ADM_MOBIL_FIRMA') IS NOT NULL EXEC sp_executesql N'DELETE FROM dbo.ADM_MOBIL_FIRMA WHERE FIRMA_ID = @id', N'@id INT', @id = @id;`);
      let sonuc: "SILINDI_KAYDI" | "SILINDI_ISARETI" = "SILINDI_KAYDI";
      try {
        await new sql.Request(tx).input("id", sql.Int, hedefFirmaId).query(`SAVE TRANSACTION firmaSil; DELETE FROM dbo.ADM_FIRMA WHERE FIRMA_ID = @id;`);
      } catch (err: any) {
        // 547: başka tablo firmaya bağlı. Yalnız son silme geri alınır, kayıt SILINDI işaretlenir.
        if (Number(err?.number ?? err?.originalError?.info?.number) !== 547) throw err;
        await new sql.Request(tx)
          .input("id", sql.Int, hedefFirmaId)
          .input("not", sql.NVarChar(500), not.slice(0, 500))
          .query(`ROLLBACK TRANSACTION firmaSil; UPDATE dbo.ADM_FIRMA SET DURUM = 'SILINDI', DURUM_NOTU = @not, DURUM_TARIHI = GETDATE() WHERE FIRMA_ID = @id;`);
        sonuc = "SILINDI_ISARETI";
      }
      await tx.commit();
      return sonuc;
    } catch (err) {
      await tx.rollback().catch(() => undefined);
      throw err;
    }
  }
}

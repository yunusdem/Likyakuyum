import sql from "mssql";
import { getAdminPool } from "../../config/adminDb.config.js";
import { FirmaDto, FirmaDurum, LisansDurumu, LISANS_UYARI_GUN } from "../../types/admin.types.js";

const SECIM = `
  SELECT f.FIRMA_ID, f.FIRMA_KODU, f.MUSTERI_NO, f.PRG_TUR, f.UNVAN, f.VKN_TCKN, f.VERGI_DAIRESI, f.YETKILI_KISI, f.TELEFON, f.EPOSTA, f.ADRES,
         f.DURUM, f.DURUM_NOTU, f.DURUM_TARIHI, f.BAGLANTI_MODU, f.DB_SERVER, f.DB_PORT, f.DB_NAME, f.DB_USER,
         CAST(CASE WHEN f.DB_SIFRE_ENC IS NULL THEN 0 ELSE 1 END AS BIT) AS DB_SIFRE_TANIMLI,
         f.EPOSTA_DOGRULANDI, f.EPOSTA_DOGRULAMA_TARIHI, f.EPOSTA_DOGRULAMA_KAYNAK, f.EPOSTA_SON_GONDERIM,
         CASE WHEN f.EPOSTA_TOKEN_HASH IS NOT NULL AND f.EPOSTA_TOKEN_BITIS > GETDATE() THEN f.EPOSTA_TOKEN_BITIS END AS EPOSTA_BAGLANTI_BITIS,
         f.DOGRULANDI, f.DOGRULAYAN_ADMIN_ID, a.KULLANICI_ADI AS DOGRULAYAN_ADMIN, f.DOGRULAMA_TARIHI, f.DOGRULAMA_NOTU,
         f.DB_SON_TEST_TARIHI, f.DB_SON_TEST_SONUCU, f.MASAK_DURUMU, f.MASAK_SON_KONTROL, f.OLUSTURMA_TARIHI,
         f.SILINME_PLANI, f.SILINDI_TARIHI, f.YEDEK_DOSYA, f.YEDEK_TARIHI, f.YEDEK_BOYUT, f.YEDEK_SILINME_PLANI,
         f.MAKINE_KIMLIGI, f.SURUM, f.HEDEF_SURUM, f.SON_GORULME, f.BILDIRILEN_LISANS_DURUMU, f.BILDIRILEN_KILIT_NEDENI,
         f.BILDIRILEN_KULLANICI_SAYISI,
         -- Kurulum (exe) firmasının kullanıcıları kendi veritabanındadır: sayı programın son bildiriminden (merkezde hesabı yok, hep 0 görünüyordu)
         CASE WHEN f.BAGLANTI_MODU = 'setup' THEN ISNULL(f.BILDIRILEN_KULLANICI_SAYISI, 0)
              ELSE (SELECT COUNT(*) FROM dbo.ADM_KULLANICI k WHERE k.FIRMA_ID = f.FIRMA_ID AND k.DURUM = 'AKTIF') END AS KULLANICI_SAYISI,
         l.LISANS_ID, l.BASLANGIC, l.BITIS, l.KULLANICI_LIMITI, l.PAKET_ADI,
         DATEDIFF(DAY, CAST(GETDATE() AS DATE), l.BITIS) AS KALAN_GUN
  FROM dbo.ADM_FIRMA f
  LEFT JOIN dbo.ADM_LISANS l ON l.FIRMA_ID = f.FIRMA_ID AND l.AKTIF = 1
  LEFT JOIN dbo.ADM_ADMIN a ON a.ADMIN_ID = f.DOGRULAYAN_ADMIN_ID
`;

/** DATE kolonu (UTC gece yarısı olarak okunur) → 'YYYY-AA-GG' */
export const gunYaz = (d: Date): string => d.toISOString().slice(0, 10);

const lisansDurumu = (lisansId: number | null, kalanGun: number | null): LisansDurumu => {
  if (lisansId === null || kalanGun === null) return "YOK";
  if (kalanGun < 0) return "BITMIS"; // bitiş günü dahil geçerlidir
  return kalanGun <= LISANS_UYARI_GUN ? "YAKINDA" : "GECERLI";
};

const satirdan = (r: any): FirmaDto => ({
  firmaId: r.FIRMA_ID,
  firmaKodu: r.FIRMA_KODU,
  musteriNo: r.MUSTERI_NO ?? null,
  prgTur: r.PRG_TUR ?? 0,
  unvan: r.UNVAN,
  vknTckn: r.VKN_TCKN ?? null,
  vergiDairesi: r.VERGI_DAIRESI ?? null,
  yetkiliKisi: r.YETKILI_KISI ?? null,
  telefon: r.TELEFON ?? null,
  eposta: r.EPOSTA ?? null,
  adres: r.ADRES ?? null,
  durum: r.DURUM,
  durumNotu: r.DURUM_NOTU ?? null,
  durumTarihi: r.DURUM_TARIHI ?? null,
  baglantiModu: r.BAGLANTI_MODU,
  dbServer: r.DB_SERVER,
  dbPort: r.DB_PORT,
  dbName: r.DB_NAME,
  dbUser: r.DB_USER ?? null,
  dbSifreTanimli: !!r.DB_SIFRE_TANIMLI,
  dogrulandi: !!r.DOGRULANDI,
  dogrulayanAdminId: r.DOGRULAYAN_ADMIN_ID ?? null,
  dogrulayanAdmin: r.DOGRULAYAN_ADMIN ?? null,
  dogrulamaTarihi: r.DOGRULAMA_TARIHI ?? null,
  dogrulamaNotu: r.DOGRULAMA_NOTU ?? null,
  epostaDogrulandi: !!r.EPOSTA_DOGRULANDI,
  epostaDogrulamaTarihi: r.EPOSTA_DOGRULAMA_TARIHI ?? null,
  epostaDogrulamaKaynak: r.EPOSTA_DOGRULAMA_KAYNAK ?? null,
  epostaSonGonderim: r.EPOSTA_SON_GONDERIM ?? null,
  epostaBaglantiBitis: r.EPOSTA_BAGLANTI_BITIS ?? null,
  dbSonTestTarihi: r.DB_SON_TEST_TARIHI ?? null,
  dbSonTestSonucu: r.DB_SON_TEST_SONUCU ?? null,
  masakDurumu: r.MASAK_DURUMU ?? null,
  masakSonKontrol: r.MASAK_SON_KONTROL ?? null,
  olusturmaTarihi: r.OLUSTURMA_TARIHI,
  kullaniciSayisi: r.KULLANICI_SAYISI || 0,
  lisansDurumu: lisansDurumu(r.LISANS_ID ?? null, r.KALAN_GUN ?? null),
  lisansKalanGun: r.LISANS_ID ? r.KALAN_GUN : null,
  aktifLisans: r.LISANS_ID
    ? {
        lisansId: r.LISANS_ID,
        baslangic: gunYaz(r.BASLANGIC),
        bitis: gunYaz(r.BITIS),
        kullaniciLimiti: r.KULLANICI_LIMITI,
        paketAdi: r.PAKET_ADI ?? null,
      }
    : null,
  silinmePlani: r.SILINME_PLANI ?? null,
  silindiTarihi: r.SILINDI_TARIHI ?? null,
  yedekTarihi: r.YEDEK_TARIHI ?? null,
  yedekBoyut: r.YEDEK_BOYUT === null || r.YEDEK_BOYUT === undefined ? null : Number(r.YEDEK_BOYUT),
  yedekVar: !!r.YEDEK_DOSYA,
  yedekSilinmePlani: r.YEDEK_SILINME_PLANI ?? null,
  makineKimligi: r.MAKINE_KIMLIGI ?? null,
  surum: r.SURUM ?? null,
  hedefSurum: r.HEDEF_SURUM ?? null,
  sonGorulme: r.SON_GORULME ?? null,
  bildirilenLisansDurumu: r.BILDIRILEN_LISANS_DURUMU ?? null,
  bildirilenKilitNedeni: r.BILDIRILEN_KILIT_NEDENI ?? null,
  bildirilenKullaniciSayisi: r.BILDIRILEN_KULLANICI_SAYISI ?? null,
});

/** Tabloya yazılan, servis tarafından hazırlanmış alanlar. */
export interface FirmaYazim {
  firmaKodu: string;
  musteriNo: string;
  prgTur: number;
  unvan: string;
  vknTckn: string | null;
  vergiDairesi: string | null;
  yetkiliKisi: string | null;
  telefon: string | null;
  eposta: string | null;
  adres: string | null;
  baglantiModu: string;
  dbServer: string;
  dbPort: number;
  dbName: string;
  dbAnahtar: string;
  dbUser: string | null;
}

const yazimGirdileri = (req: sql.Request, v: FirmaYazim): sql.Request =>
  req
    .input("firmaKodu", sql.VarChar(20), v.firmaKodu)
    .input("musteriNo", sql.VarChar(20), v.musteriNo)
    .input("prgTur", sql.Int, v.prgTur)
    .input("unvan", sql.NVarChar(200), v.unvan)
    .input("vknTckn", sql.VarChar(11), v.vknTckn)
    .input("vergiDairesi", sql.NVarChar(100), v.vergiDairesi)
    .input("yetkiliKisi", sql.NVarChar(100), v.yetkiliKisi)
    .input("telefon", sql.VarChar(30), v.telefon)
    .input("eposta", sql.NVarChar(150), v.eposta)
    .input("adres", sql.NVarChar(500), v.adres)
    .input("baglantiModu", sql.VarChar(10), v.baglantiModu)
    .input("dbServer", sql.NVarChar(200), v.dbServer)
    .input("dbPort", sql.Int, v.dbPort)
    .input("dbName", sql.NVarChar(128), v.dbName)
    .input("dbAnahtar", sql.VarChar(400), v.dbAnahtar)
    .input("dbUser", sql.NVarChar(128), v.dbUser);

export class FirmaSqlRepository {
  public static async listele(): Promise<FirmaDto[]> {
    const pool = await getAdminPool();
    const res = await pool.request().query(`${SECIM} ORDER BY f.UNVAN`);
    return res.recordset.map(satirdan);
  }

  public static async idIleBul(firmaId: number): Promise<FirmaDto | null> {
    const pool = await getAdminPool();
    const res = await pool.request().input("id", sql.Int, firmaId).query(`${SECIM} WHERE f.FIRMA_ID = @id`);
    return res.recordset[0] ? satirdan(res.recordset[0]) : null;
  }

  /** Giriş anında: kullanıcının bağlandığı sunucu+veritabanından firmayı bulur (bkz. firmaDbAnahtari). */
  public static async anahtarIleBul(dbAnahtar: string): Promise<FirmaDto | null> {
    const pool = await getAdminPool();
    const res = await pool.request().input("anahtar", sql.VarChar(400), dbAnahtar).query(`${SECIM} WHERE f.DB_ANAHTAR = @anahtar`);
    return res.recordset[0] ? satirdan(res.recordset[0]) : null;
  }

  /** Giriş ekranı: müşteri noya bağlı firmalar (her biri bir veritabanı). Pasif firmalar listelenmez. */
  public static async musteriNoIleListele(
    musteriNo: string
  ): Promise<{ firmaId: number; unvan: string; dbName: string; durum: FirmaDurum }[]> {
    const pool = await getAdminPool();
    const res = await pool
      .request()
      .input("no", sql.VarChar(20), musteriNo)
      .query(`SELECT FIRMA_ID, UNVAN, DB_NAME, DURUM FROM dbo.ADM_FIRMA
              WHERE MUSTERI_NO = @no AND DURUM IN ('AKTIF', 'DONDURULMUS') AND BAGLANTI_MODU <> 'setup' ORDER BY UNVAN, DB_NAME`);
    return res.recordset.map((r: any) => ({ firmaId: r.FIRMA_ID, unvan: r.UNVAN, dbName: r.DB_NAME, durum: r.DURUM }));
  }

  public static async ekle(v: FirmaYazim, dbSifreEnc: string | null): Promise<number> {
    const pool = await getAdminPool();
    const res = await yazimGirdileri(pool.request(), v).input("dbSifreEnc", sql.VarChar(600), dbSifreEnc).query(`
      INSERT INTO dbo.ADM_FIRMA (FIRMA_KODU, MUSTERI_NO, PRG_TUR, UNVAN, VKN_TCKN, VERGI_DAIRESI, YETKILI_KISI, TELEFON, EPOSTA, ADRES,
                                 BAGLANTI_MODU, DB_SERVER, DB_PORT, DB_NAME, DB_ANAHTAR, DB_USER, DB_SIFRE_ENC, DURUM_TARIHI)
      VALUES (@firmaKodu, @musteriNo, @prgTur, @unvan, @vknTckn, @vergiDairesi, @yetkiliKisi, @telefon, @eposta, @adres,
              @baglantiModu, @dbServer, @dbPort, @dbName, @dbAnahtar, @dbUser, @dbSifreEnc, GETDATE());
      SELECT CAST(SCOPE_IDENTITY() AS INT) AS FIRMA_ID;
    `);
    return res.recordset[0].FIRMA_ID;
  }

  /** Firma kodu ya da veritabanı (eşleme anahtarı) başka bir firmada kullanılıyor mu (bulut klonlamadan önce). */
  public static async cakismaVarMi(firmaKodu: string, dbAnahtar: string): Promise<"KOD" | "DB" | null> {
    const pool = await getAdminPool();
    const res = await pool
      .request()
      .input("kod", sql.VarChar(20), firmaKodu)
      .input("anahtar", sql.VarChar(400), dbAnahtar)
      .query(`SELECT
                (SELECT COUNT(*) FROM dbo.ADM_FIRMA WHERE FIRMA_KODU = @kod) AS KOD,
                (SELECT COUNT(*) FROM dbo.ADM_FIRMA WHERE DB_ANAHTAR = @anahtar) AS DB`);
    const r = res.recordset[0];
    return r.KOD > 0 ? "KOD" : r.DB > 0 ? "DB" : null;
  }

  /** Firma veritabanına uygulanmış en yüksek göç numarası (sürüm yayınında ve yeni bulut firması açılırken yazılır) */
  public static async semaSurumuYaz(firmaId: number, surum: number): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("s", sql.Int, surum)
      .query(`UPDATE dbo.ADM_FIRMA SET SEMA_SURUMU = @s WHERE FIRMA_ID = @id`);
  }

  /**
   * Bulut klonlama yarıda kalınca az önce açılan firma kaydını ve ona bağlı ilk kayıtları (kullanıcı, lisans,
   * modül ayarı) tek işlemde siler. Başka bir tablo firmaya bağlanmışsa silmez, hata fırlatır.
   */
  public static async yeniFirmayiGeriAl(firmaId: number): Promise<void> {
    const pool = await getAdminPool();
    const tx = new sql.Transaction(pool);
    await tx.begin();
    try {
      await new sql.Request(tx).input("id", sql.Int, firmaId).query(`
        DELETE FROM dbo.ADM_KULLANICI WHERE FIRMA_ID = @id;
        DELETE FROM dbo.ADM_LISANS WHERE FIRMA_ID = @id;
        DELETE FROM dbo.ADM_FIRMA_MODUL WHERE FIRMA_ID = @id;
        IF OBJECT_ID('dbo.ADM_FIRMA_MODUL_ISTISNA') IS NOT NULL
          EXEC sp_executesql N'DELETE FROM dbo.ADM_FIRMA_MODUL_ISTISNA WHERE FIRMA_ID = @id', N'@id INT', @id = @id;
        DELETE FROM dbo.ADM_FIRMA WHERE FIRMA_ID = @id;
      `);
      await tx.commit();
    } catch (err) {
      await tx.rollback().catch(() => undefined);
      throw err;
    }
  }

  /** dbSifreEnc undefined ise kayıtlı şifreye dokunulmaz; null ise silinir. */
  public static async guncelle(firmaId: number, v: FirmaYazim, dbSifreEnc: string | null | undefined): Promise<void> {
    const pool = await getAdminPool();
    const req = yazimGirdileri(pool.request(), v).input("id", sql.Int, firmaId);
    if (dbSifreEnc !== undefined) req.input("dbSifreEnc", sql.VarChar(600), dbSifreEnc);
    await req.query(`
      UPDATE dbo.ADM_FIRMA SET
        FIRMA_KODU = @firmaKodu, MUSTERI_NO = @musteriNo, PRG_TUR = @prgTur, UNVAN = @unvan, VKN_TCKN = @vknTckn, VERGI_DAIRESI = @vergiDairesi,
        YETKILI_KISI = @yetkiliKisi, TELEFON = @telefon, EPOSTA = @eposta, ADRES = @adres,
        BAGLANTI_MODU = @baglantiModu, DB_SERVER = @dbServer, DB_PORT = @dbPort, DB_NAME = @dbName,
        DB_ANAHTAR = @dbAnahtar, DB_USER = @dbUser,
        -- E-posta adresi değiştiyse doğrulama ve bekleyen bağlantı geçersiz olur (doğrulanan adres artık bu değil)
        EPOSTA_DOGRULANDI = CASE WHEN ISNULL(@eposta, N'') = ISNULL(EPOSTA, N'') THEN EPOSTA_DOGRULANDI ELSE 0 END,
        EPOSTA_DOGRULAMA_TARIHI = CASE WHEN ISNULL(@eposta, N'') = ISNULL(EPOSTA, N'') THEN EPOSTA_DOGRULAMA_TARIHI ELSE NULL END,
        EPOSTA_DOGRULAMA_KAYNAK = CASE WHEN ISNULL(@eposta, N'') = ISNULL(EPOSTA, N'') THEN EPOSTA_DOGRULAMA_KAYNAK ELSE NULL END,
        EPOSTA_TOKEN_HASH = CASE WHEN ISNULL(@eposta, N'') = ISNULL(EPOSTA, N'') THEN EPOSTA_TOKEN_HASH ELSE NULL END,
        EPOSTA_TOKEN_BITIS = CASE WHEN ISNULL(@eposta, N'') = ISNULL(EPOSTA, N'') THEN EPOSTA_TOKEN_BITIS ELSE NULL END
        ${dbSifreEnc !== undefined ? ", DB_SIFRE_ENC = @dbSifreEnc" : ""}
      WHERE FIRMA_ID = @id
    `);
  }

  public static async durumDegistir(firmaId: number, durum: FirmaDurum, not: string | null): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("durum", sql.VarChar(12), durum)
      .input("not", sql.NVarChar(500), not)
      .query(`UPDATE dbo.ADM_FIRMA SET DURUM = @durum, DURUM_NOTU = @not, DURUM_TARIHI = GETDATE() WHERE FIRMA_ID = @id`);
  }

  public static async dogrulamaYaz(
    firmaId: number,
    dogrulandi: boolean,
    adminId: number,
    not: string | null
  ): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("dogrulandi", sql.Bit, dogrulandi)
      .input("adminId", sql.Int, adminId)
      .input("not", sql.NVarChar(500), not).query(`
        UPDATE dbo.ADM_FIRMA
        SET DOGRULANDI = @dogrulandi, DOGRULAYAN_ADMIN_ID = @adminId, DOGRULAMA_TARIHI = GETDATE(), DOGRULAMA_NOTU = @not
        WHERE FIRMA_ID = @id
      `);
  }

  /** Firma veritabanına bağlanmak için gereken bilgiler; şifre şifreli haliyle döner, yalnızca serviste çözülür. */
  public static async baglantiBilgisi(
    firmaId: number
  ): Promise<{ dbServer: string; dbPort: number; dbName: string; dbUser: string | null; dbSifreEnc: string | null } | null> {
    const pool = await getAdminPool();
    const res = await pool
      .request()
      .input("id", sql.Int, firmaId)
      .query(`SELECT DB_SERVER, DB_PORT, DB_NAME, DB_USER, DB_SIFRE_ENC FROM dbo.ADM_FIRMA WHERE FIRMA_ID = @id`);
    const r = res.recordset[0];
    if (!r) return null;
    return {
      dbServer: r.DB_SERVER,
      dbPort: r.DB_PORT,
      dbName: r.DB_NAME,
      dbUser: r.DB_USER ?? null,
      dbSifreEnc: r.DB_SIFRE_ENC ?? null,
    };
  }

  // ------------------------------------------------------------ e-posta doğrulaması

  public static async epostaSonGonderimdenBeriSn(firmaId: number): Promise<number | null> {
    const pool = await getAdminPool();
    const res = await pool
      .request()
      .input("id", sql.Int, firmaId)
      .query(`SELECT DATEDIFF(SECOND, EPOSTA_SON_GONDERIM, GETDATE()) AS SN FROM dbo.ADM_FIRMA WHERE FIRMA_ID = @id`);
    return res.recordset[0]?.SN ?? null;
  }

  /** Yeni bağlantının özetini yazar; önceki bağlantı (varsa) böylece geçersiz olur. */
  public static async epostaAnahtariYaz(firmaId: number, anahtarOzeti: string, gecerlilikSaat: number): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("ozet", sql.VarChar(64), anahtarOzeti)
      .input("saat", sql.Int, gecerlilikSaat).query(`
        UPDATE dbo.ADM_FIRMA
        SET EPOSTA_TOKEN_HASH = @ozet, EPOSTA_TOKEN_BITIS = DATEADD(HOUR, @saat, GETDATE()), EPOSTA_SON_GONDERIM = GETDATE()
        WHERE FIRMA_ID = @id
      `);
  }

  /**
   * Bağlantıdaki anahtarın özetiyle doğrular. Tek ifade: anahtar aynı anda iki kez kullanılamaz (ilk UPDATE özeti siler).
   * Eşleşme yoksa / süresi dolmuşsa null.
   */
  public static async epostaAnahtariylaDogrula(
    anahtarOzeti: string
  ): Promise<{ firmaId: number; unvan: string; eposta: string } | null> {
    const pool = await getAdminPool();
    const res = await pool.request().input("ozet", sql.VarChar(64), anahtarOzeti).query(`
      UPDATE dbo.ADM_FIRMA
      SET EPOSTA_DOGRULANDI = 1, EPOSTA_DOGRULAMA_TARIHI = GETDATE(), EPOSTA_DOGRULAMA_KAYNAK = 'MAIL',
          EPOSTA_TOKEN_HASH = NULL, EPOSTA_TOKEN_BITIS = NULL
      OUTPUT inserted.FIRMA_ID, inserted.UNVAN, inserted.EPOSTA
      WHERE EPOSTA_TOKEN_HASH = @ozet AND EPOSTA_TOKEN_BITIS > GETDATE() AND EPOSTA IS NOT NULL
    `);
    const r = res.recordset[0];
    return r ? { firmaId: r.FIRMA_ID, unvan: r.UNVAN, eposta: r.EPOSTA } : null;
  }

  public static async epostaDogrulamaElleYaz(firmaId: number, dogrulandi: boolean): Promise<void> {
    const pool = await getAdminPool();
    await pool.request().input("id", sql.Int, firmaId).input("d", sql.Bit, dogrulandi).query(`
      UPDATE dbo.ADM_FIRMA
      SET EPOSTA_DOGRULANDI = @d,
          EPOSTA_DOGRULAMA_TARIHI = CASE WHEN @d = 1 THEN GETDATE() ELSE NULL END,
          EPOSTA_DOGRULAMA_KAYNAK = CASE WHEN @d = 1 THEN 'ADMIN' ELSE NULL END,
          EPOSTA_TOKEN_HASH = NULL, EPOSTA_TOKEN_BITIS = NULL
      WHERE FIRMA_ID = @id
    `);
  }

  public static async dbTestSonucuYaz(firmaId: number, sonuc: string): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("sonuc", sql.NVarChar(500), sonuc.slice(0, 500))
      .query(`UPDATE dbo.ADM_FIRMA SET DB_SON_TEST_TARIHI = GETDATE(), DB_SON_TEST_SONUCU = @sonuc WHERE FIRMA_ID = @id`);
  }

  public static async masakDurumuYaz(firmaId: number, durum: string): Promise<void> {
    const pool = await getAdminPool();
    await pool
      .request()
      .input("id", sql.Int, firmaId)
      .input("durum", sql.NVarChar(200), durum.slice(0, 200))
      .query(`UPDATE dbo.ADM_FIRMA SET MASAK_DURUMU = @durum, MASAK_SON_KONTROL = GETDATE() WHERE FIRMA_ID = @id`);
  }

  public static async ozet(): Promise<{
    firmaToplam: number;
    firmaAktif: number;
    firmaDondurulmus: number;
    firmaPasif: number;
    dogrulanmamis: number;
    kullaniciAktif: number;
  }> {
    const pool = await getAdminPool();
    const res = await pool.request().query(`
      SELECT
        (SELECT COUNT(*) FROM dbo.ADM_FIRMA) AS FIRMA_TOPLAM,
        (SELECT COUNT(*) FROM dbo.ADM_FIRMA WHERE DURUM = 'AKTIF') AS FIRMA_AKTIF,
        (SELECT COUNT(*) FROM dbo.ADM_FIRMA WHERE DURUM = 'DONDURULMUS') AS FIRMA_DONDURULMUS,
        (SELECT COUNT(*) FROM dbo.ADM_FIRMA WHERE DURUM = 'PASIF') AS FIRMA_PASIF,
        (SELECT COUNT(*) FROM dbo.ADM_FIRMA WHERE DOGRULANDI = 0 AND DURUM <> 'PASIF') AS DOGRULANMAMIS,
        (SELECT COUNT(*) FROM dbo.ADM_KULLANICI WHERE DURUM = 'AKTIF') AS KULLANICI_AKTIF
    `);
    const r = res.recordset[0];
    return {
      firmaToplam: r.FIRMA_TOPLAM,
      firmaAktif: r.FIRMA_AKTIF,
      firmaDondurulmus: r.FIRMA_DONDURULMUS,
      firmaPasif: r.FIRMA_PASIF,
      dogrulanmamis: r.DOGRULANMAMIS,
      kullaniciAktif: r.KULLANICI_AKTIF,
    };
  }
}

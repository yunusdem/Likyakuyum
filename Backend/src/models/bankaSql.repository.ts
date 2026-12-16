import { KendiKayit, kendiKayitKosulu } from "../utils/kendiKayit.js";
import sql from "mssql";
import { getDbPool } from "../config/mssql.config.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { iptalsizVe, kuyumIptalKolonlari } from "../utils/kuyumIptal.js";
import { FisDurbunFiltre, FisDurbunKolonlari, durbunFiltresiVar, durbunParametreleriniBagla, fisDurbunKosullari } from "../utils/fisDurbunFiltre.js";

/** Banka hareketi dürbünü: vezne filtresi = banka hesabı, ürün = para birimi (hareket satırı), tutar = satırların TL toplamı */
export const BANKA_DURBUN_KOLONLARI: FisDurbunKolonlari = {
  tarih: "h.TARIH",
  vezne: ["h.BANKA_ID"],
  urunExists: "EXISTS (SELECT 1 FROM TODVZ_BANKA_HAREKET_SATIRI ds WHERE ds.BANKA_HAREKET_ID = h.BANKA_HAREKET_ID AND ds.PARA_ID = @DRB_URUN)",
  tip: "h.ISLEM_TIPI",
  cari: ["c.KOD", "c.AD", "c.VERGI_KIMLIK_NO"],
  tutar: "ISNULL((SELECT SUM(ds.TUTAR_TL) FROM TODVZ_BANKA_HAREKET_SATIRI ds WHERE ds.BANKA_HAREKET_ID = h.BANKA_HAREKET_ID), 0)",
  belgeNo: ["h.BELGE_NO", "CAST(h.BANKA_HAREKET_ID AS varchar(20))"],
};

// ─── Interfaces: TODVZ_BANKA ─────────────────────────────────────────────────
export interface BankaHesapModel {
  bankaId: number;
  hesapNo: string;
  hesapAdi: string;
  iban?: string | null;
  subeAdi?: string | null;
  bankaAdiId?: number | null;
  bankaAdi?: string | null;
  eFaturadaGozuksun: boolean;
  muhHesapKodlari?: string | null;
  devir: number;
  aktif: boolean;
  toplamGiris?: number;
  toplamCikis?: number;
  bakiye?: number;
  ekleyenId?: number | null;
  eklemeZamani?: string | null;
  guncelleyenId?: number | null;
  guncellemeZamani?: string | null;
}

export interface SaveBankaHesapDto {
  bankaId?: number | null;
  hesapNo: string;
  hesapAdi: string;
  iban?: string | null;
  subeAdi?: string | null;
  bankaAdiId?: number | null;
  eFaturadaGozuksun?: boolean;
  muhHesapKodlari?: string | null;
  devir?: number;
  aktif?: boolean;
}

// ─── Interfaces: TODVZ_BANKA_HAREKET & SATIRI ────────────────────────────────
export interface BankaHareketSatiriModel {
  bankaHareketId: number;
  satirNo: number;
  paraId: number;
  paraKodu?: string;
  paraAdi?: string;
  meblag: number;
  kur: number;
  giseKuru: number;
  tutarTl: number;
  aciklama?: string | null;
}

export interface BankaHareketModel {
  bankaHareketId: number;
  islemTipi: number; // 0: Havale Alma, 1: Havale Gönderme, 2: Kasadan Bankaya Nakit, 3: Bankadan Kasaya Nakit, 4: Virman
  bankaId: number;
  bankaHesapNo?: string;
  bankaHesapAdi?: string;
  bankaIban?: string;
  hedefBankaId?: number | null;
  hedefBankaHesapNo?: string | null;
  hedefBankaHesapAdi?: string | null;
  cariKartId?: number | null;
  cariKod?: string | null;
  cariUnvan?: string | null;
  vezneId?: number | null;
  vezneKod?: string | null;
  vezneAd?: string | null;
  tarih: string;
  belgeNo?: string | null;
  aciklama?: string | null;
  iptal: boolean;
  iptalTarihi?: string | null;
  toplamTutarTl?: number;
  toplamMeblag?: number;
  ekleyenId?: number | null;
  eklemeZamani?: string | null;
  guncelleyenId?: number | null;
  guncellemeZamani?: string | null;
  satirlar: BankaHareketSatiriModel[];
  /**
   * Banka fişi değil, bir fişin Hesap (banka) ödeme satırı: salt okunur, kendi fiş ekranından düzenlenir
   * (docs/EBANKA_MUHASEBELESTIRME_YOL_HARITASI.md M17). Bakiye bu satırları zaten sayıyor (listBankalar).
   */
  kaynak?: "sarraf" | "perakende" | "ticari";
  kaynakFisId?: number;
}

export interface SaveBankaHareketSatiriDto {
  satirNo?: number;
  paraId: number;
  meblag: number;
  kur?: number;
  giseKuru?: number;
  tutarTl?: number;
  aciklama?: string | null;
}

export interface SaveBankaHareketDto {
  bankaHareketId?: number | null;
  islemTipi: number;
  bankaId: number;
  bankaHesapNo?: string;
  bankaHesapAdi?: string;
  hedefBankaId?: number | null;
  cariKartId?: number | null;
  vezneId?: number | null;
  tarih: string;
  belgeNo?: string | null;
  aciklama?: string | null;
  satirlar: SaveBankaHareketSatiriDto[];
}

export class BankaSqlRepository {
  /**
   * Tabloların veritabanında var olduğunu denetler ve gerekirse oluşturur.
   */
  public static async ensureTables(pool: sql.ConnectionPool): Promise<void> {
    try {
      await pool.request().batch(`
        IF OBJECT_ID('TODVZ_BANKA', 'U') IS NULL
        BEGIN
          CREATE TABLE [dbo].[TODVZ_BANKA] (
            [BANKA_ID] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
            [HESAP_NO] VARCHAR(50) NOT NULL,
            [HESAP_ADI] VARCHAR(200) NOT NULL,
            [IBAN] VARCHAR(34) NULL,
            [SUBE_ADI] VARCHAR(100) NULL,
            [BANKA_ADI_ID] INT NULL,
            [E_FATURADA_GOZUKSUN] BIT NOT NULL DEFAULT 0,
            [MUH_HESAP_KODLARI] VARCHAR(500) NULL,
            [DEVIR] FLOAT NOT NULL DEFAULT 0,
            [AKTIF] BIT NOT NULL DEFAULT 1,
            [EKLEYEN_ID] INT NULL,
            [EKLEME_ZAMANI] DATETIME NOT NULL DEFAULT GETDATE(),
            [GUNCELLEYEN_ID] INT NULL,
            [GUNCELLEME_ZAMANI] DATETIME NULL
          );
        END;

        IF OBJECT_ID('TODVZ_BANKA_HAREKET', 'U') IS NULL
        BEGIN
          CREATE TABLE [dbo].[TODVZ_BANKA_HAREKET] (
            [BANKA_HAREKET_ID] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
            [ISLEM_TIPI] TINYINT NOT NULL,
            [BANKA_ID] INT NOT NULL,
            [CARI_KART_ID] INT NULL,
            [VEZNE_ID] INT NULL,
            [TARIH] DATETIME NOT NULL DEFAULT GETDATE(),
            [BELGE_NO] VARCHAR(50) NULL,
            [ACIKLAMA] VARCHAR(250) NULL,
            [IPTAL] BIT NOT NULL DEFAULT 0,
            [IPTAL_TARIHI] DATETIME NULL,
            [EKLEYEN_ID] INT NULL,
            [EKLEME_ZAMANI] DATETIME NOT NULL DEFAULT GETDATE(),
            [GUNCELLEYEN_ID] INT NULL,
            [GUNCELLEME_ZAMANI] DATETIME NULL
          );
        END;

        IF OBJECT_ID('TODVZ_BANKA_HAREKET_SATIRI', 'U') IS NULL
        BEGIN
          CREATE TABLE [dbo].[TODVZ_BANKA_HAREKET_SATIRI] (
            [BANKA_HAREKET_ID] INT NOT NULL,
            [SATIR_NO] INT NOT NULL,
            [PARA_ID] INT NOT NULL,
            [MEBLAG] FLOAT NOT NULL DEFAULT 0,
            [KUR] FLOAT NOT NULL DEFAULT 1,
            [GISE_KURU] FLOAT NOT NULL DEFAULT 1,
            [TUTAR_TL] FLOAT NOT NULL DEFAULT 0,
            [ACIKLAMA] VARCHAR(250) NULL,
            CONSTRAINT [PK_TODVZ_BANKA_HAREKET_SATIRI] PRIMARY KEY CLUSTERED ([BANKA_HAREKET_ID] ASC, [SATIR_NO] ASC)
          );
        END;

        IF COL_LENGTH('dbo.TODVZ_BANKA_HAREKET', 'HEDEF_BANKA_ID') IS NULL
        BEGIN
          ALTER TABLE [dbo].[TODVZ_BANKA_HAREKET] ADD [HEDEF_BANKA_ID] INT NULL;
        END;
      `);
    } catch (err: any) {
      logger.warn(`[BankaSqlRepository.ensureTables] Warning: ${err.message}`);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // A - BANKA HESAP KARTLARI CRUD
  // ═══════════════════════════════════════════════════════════════════════════

  public static async listBankalar(
    filter?: { search?: string; aktif?: boolean },
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<BankaHesapModel[]> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureTables(pool);

    // Sarraf fişi Hesap satırının bankası ödeme satırının CARI_KART_ID'sindedir; eski şemada kolon (ya da tablo) yoksa o kaynak bakiyeye girmez
    // (listFisBankaSatirlari ile aynı koruma; kolonsuz veritabanında banka listesi "Invalid column name" veriyordu — ortak alan denetimi 19.11.2026, #12)
    const sarrafKaynak = (await pool.request().query(`
      SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_ODEME_SATIRI') IS NULL OR OBJECT_ID('dbo.TODVZ_SARRAF_FISI') IS NULL
        OR COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'CARI_KART_ID') IS NULL THEN 0 ELSE 1 END AS V`)).recordset[0]?.V;
    // İptal edilen sarraf / perakende fişi (göç 056) banka bakiyesine girmez — silinmiş gibi (docs/EBELGE_IPTAL_YOL_HARITASI.md K8)
    const iptalKolonu = await kuyumIptalKolonlari(pool);
    const sarrafBanka = (tip: number) => sarrafKaynak ? `ISNULL((
          SELECT SUM(os.TUTAR)
          FROM TODVZ_ODEME_SATIRI os
          JOIN TODVZ_SARRAF_FISI sf ON os.SARRAF_FISI_ID = sf.SARRAF_FISI_ID
          WHERE (os.CARI_KART_ID = b.BANKA_ID OR os.POS_CIHAZI_ID = b.BANKA_ID) AND os.ODEME_ARACI_TURU = 3 AND sf.TIP = ${tip}${iptalsizVe(iptalKolonu.sarraf, "sf")}
        ), 0)` : "0";

    let query = `
      SELECT 
        b.BANKA_ID,
        b.HESAP_NO,
        b.HESAP_ADI,
        b.IBAN,
        b.SUBE_ADI,
        b.BANKA_ADI_ID,
        COALESCE(c.AD, tm.AD, '') AS BANKA_KURUM_ADI,
        b.E_FATURADA_GOZUKSUN,
        b.MUH_HESAP_KODLARI,
        b.DEVIR,
        b.AKTIF,
        b.EKLEYEN_ID,
        b.EKLEME_ZAMANI,
        b.GUNCELLEYEN_ID,
        b.GUNCELLEME_ZAMANI,
        ISNULL((
          SELECT SUM(s.TUTAR_TL)
          FROM TODVZ_BANKA_HAREKET h
          JOIN TODVZ_BANKA_HAREKET_SATIRI s ON s.BANKA_HAREKET_ID = h.BANKA_HAREKET_ID
          WHERE h.IPTAL = 0 AND ((h.BANKA_ID = b.BANKA_ID AND h.ISLEM_TIPI IN (0, 2)) OR (h.HEDEF_BANKA_ID = b.BANKA_ID AND h.ISLEM_TIPI = 4))
        ), 0) + ${sarrafBanka(1)} + ISNULL((
          SELECT SUM(fo.TUTAR)
          FROM TODVZ_FATURA_ODEME fo
          JOIN TODVZ_FATURA fat ON fo.FATURA_ID = fat.FATURA_ID
          WHERE (fo.CARI_KART_ID = b.BANKA_ID OR fo.POS_CIHAZI_ID = b.BANKA_ID) AND fo.ODEME_ARACI_TURU = 3 AND fat.FATURA_TIPI = 1${iptalsizVe(iptalKolonu.fatura, "fat")}
        ), 0) AS TOPLAM_GIRIS,
        ISNULL((
          SELECT SUM(s.TUTAR_TL)
          FROM TODVZ_BANKA_HAREKET h
          JOIN TODVZ_BANKA_HAREKET_SATIRI s ON s.BANKA_HAREKET_ID = h.BANKA_HAREKET_ID
          WHERE h.BANKA_ID = b.BANKA_ID AND h.IPTAL = 0 AND h.ISLEM_TIPI IN (1, 3, 4)
        ), 0) + ${sarrafBanka(0)} + ISNULL((
          SELECT SUM(fo.TUTAR)
          FROM TODVZ_FATURA_ODEME fo
          JOIN TODVZ_FATURA fat ON fo.FATURA_ID = fat.FATURA_ID
          WHERE (fo.CARI_KART_ID = b.BANKA_ID OR fo.POS_CIHAZI_ID = b.BANKA_ID) AND fo.ODEME_ARACI_TURU = 3 AND fat.FATURA_TIPI = 2${iptalsizVe(iptalKolonu.fatura, "fat")}
        ), 0) AS TOPLAM_CIKIS
      FROM TODVZ_BANKA b
      LEFT JOIN TODVZ_TABLO_MADDESI tm ON tm.TABLO_MADDESI_ID = b.BANKA_ADI_ID
      LEFT JOIN TODVZ_CARI_KART c ON c.CARI_KART_ID = b.BANKA_ADI_ID
      WHERE 1=1
    `;

    const request = pool.request();

    if (filter?.aktif !== undefined) {
      query += ` AND b.AKTIF = @AKTIF`;
      request.input("AKTIF", sql.Bit, filter.aktif ? 1 : 0);
    }

    if (filter?.search && filter.search.trim()) {
      query += ` AND (
        b.HESAP_NO LIKE @SEARCH OR 
        b.HESAP_ADI LIKE @SEARCH OR 
        b.IBAN LIKE @SEARCH OR 
        b.SUBE_ADI LIKE @SEARCH OR
        tm.AD LIKE @SEARCH OR
        c.AD LIKE @SEARCH
      )`;
      request.input("SEARCH", sql.VarChar(100), `%${filter.search.trim()}%`);
    }

    query += ` ORDER BY b.HESAP_NO ASC, b.HESAP_ADI ASC`;

    const res = await request.query(query);

    return (res.recordset || []).map((r: any) => {
      const devir = Number(r.DEVIR) || 0;
      const toplamGiris = Number(r.TOPLAM_GIRIS) || 0;
      const toplamCikis = Number(r.TOPLAM_CIKIS) || 0;
      return {
        bankaId: r.BANKA_ID,
        hesapNo: (r.HESAP_NO || "").trim(),
        hesapAdi: (r.HESAP_ADI || "").trim(),
        iban: r.IBAN ? (r.IBAN || "").trim() : null,
        subeAdi: r.SUBE_ADI ? (r.SUBE_ADI || "").trim() : null,
        bankaAdiId: r.BANKA_ADI_ID || null,
        bankaAdi: r.BANKA_KURUM_ADI ? r.BANKA_KURUM_ADI.trim() : null,
        eFaturadaGozuksun: Boolean(r.E_FATURADA_GOZUKSUN),
        muhHesapKodlari: r.MUH_HESAP_KODLARI || null,
        devir,
        aktif: Boolean(r.AKTIF),
        toplamGiris,
        toplamCikis,
        bakiye: devir + toplamGiris - toplamCikis,
        ekleyenId: r.EKLEYEN_ID,
        eklemeZamani: r.EKLEME_ZAMANI ? new Date(r.EKLEME_ZAMANI).toISOString() : null,
        guncelleyenId: r.GUNCELLEYEN_ID,
        guncellemeZamani: r.GUNCELLEME_ZAMANI ? new Date(r.GUNCELLEME_ZAMANI).toISOString() : null,
      };
    });
  }

  public static async getBankaById(
    bankaId: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<BankaHesapModel | null> {
    const list = await this.listBankalar(undefined, dbContext);
    const item = list.find((b) => b.bankaId === bankaId);
    return item || null;
  }

  public static async getNextHesapNo(dbContext?: { dbServer?: string; dbName?: string }): Promise<string> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureTables(pool);
    const res = await pool.request().query(`
      SELECT TOP 1 HESAP_NO FROM TODVZ_BANKA ORDER BY BANKA_ID DESC
    `);
    const last = res.recordset?.[0]?.HESAP_NO;
    if (!last) return "102.01.001";
    const parts = last.split(".");
    if (parts.length === 3 && !isNaN(Number(parts[2]))) {
      const nextNum = Number(parts[2]) + 1;
      return `${parts[0]}.${parts[1]}.${String(nextNum).padStart(3, "0")}`;
    }
    return `102.01.${String(Date.now()).slice(-3)}`;
  }

  public static async saveBanka(
    dto: SaveBankaHesapDto,
    kullaniciId?: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<BankaHesapModel> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureTables(pool);

    const isUpdate = dto.bankaId !== undefined && dto.bankaId !== null && Number(dto.bankaId) > 0;
    const req = pool.request();

    req.input("HESAP_NO", sql.VarChar(50), (dto.hesapNo || "").trim());
    req.input("HESAP_ADI", sql.VarChar(200), (dto.hesapAdi || "").trim());
    req.input("IBAN", sql.VarChar(34), dto.iban ? dto.iban.trim() : null);
    req.input("SUBE_ADI", sql.VarChar(100), dto.subeAdi ? dto.subeAdi.trim() : null);
    req.input("BANKA_ADI_ID", sql.Int, dto.bankaAdiId || null);
    req.input("E_FATURADA_GOZUKSUN", sql.Bit, dto.eFaturadaGozuksun ? 1 : 0);
    req.input("MUH_HESAP_KODLARI", sql.VarChar(500), dto.muhHesapKodlari || null);
    req.input("DEVIR", sql.Float, Number(dto.devir) || 0);
    req.input("AKTIF", sql.Bit, dto.aktif !== undefined ? (dto.aktif ? 1 : 0) : 1);
    req.input("KULLANICI_ID", sql.Int, kullaniciId || 1);

    let savedId: number;

    if (isUpdate) {
      savedId = Number(dto.bankaId);
      req.input("BANKA_ID", sql.Int, savedId);
      await req.query(`
        UPDATE TODVZ_BANKA
        SET 
          HESAP_NO = @HESAP_NO,
          HESAP_ADI = @HESAP_ADI,
          IBAN = @IBAN,
          SUBE_ADI = @SUBE_ADI,
          BANKA_ADI_ID = @BANKA_ADI_ID,
          E_FATURADA_GOZUKSUN = @E_FATURADA_GOZUKSUN,
          MUH_HESAP_KODLARI = @MUH_HESAP_KODLARI,
          DEVIR = @DEVIR,
          AKTIF = @AKTIF,
          GUNCELLEYEN_ID = @KULLANICI_ID,
          GUNCELLEME_ZAMANI = GETDATE()
        WHERE BANKA_ID = @BANKA_ID
      `);
    } else {
      // Check if BANKA_ID is an identity column
      const checkIdentity = await pool.request().query(`
        SELECT COLUMNPROPERTY(OBJECT_ID('TODVZ_BANKA'), 'BANKA_ID', 'IsIdentity') AS IsIdentity
      `);
      const isIdentity = checkIdentity.recordset?.[0]?.IsIdentity === 1;

      if (isIdentity) {
        const insertRes = await req.query(`
          INSERT INTO TODVZ_BANKA (
            HESAP_NO, HESAP_ADI, IBAN, SUBE_ADI, BANKA_ADI_ID,
            E_FATURADA_GOZUKSUN, MUH_HESAP_KODLARI, DEVIR, AKTIF,
            EKLEYEN_ID, EKLEME_ZAMANI
          )
          VALUES (
            @HESAP_NO, @HESAP_ADI, @IBAN, @SUBE_ADI, @BANKA_ADI_ID,
            @E_FATURADA_GOZUKSUN, @MUH_HESAP_KODLARI, @DEVIR, @AKTIF,
            @KULLANICI_ID, GETDATE()
          );
          SELECT SCOPE_IDENTITY() AS [NEW_ID];
        `);
        savedId = Number(insertRes.recordset?.[0]?.NEW_ID);
      } else {
        const nextIdRes = await pool.request().query(`
          SELECT ISNULL(MAX(BANKA_ID), 0) + 1 AS [NEXT_ID] FROM TODVZ_BANKA
        `);
        savedId = Number(nextIdRes.recordset?.[0]?.NEXT_ID);
        req.input("NEW_BANKA_ID", sql.Int, savedId);
        await req.query(`
          INSERT INTO TODVZ_BANKA (
            BANKA_ID, HESAP_NO, HESAP_ADI, IBAN, SUBE_ADI, BANKA_ADI_ID,
            E_FATURADA_GOZUKSUN, MUH_HESAP_KODLARI, DEVIR, AKTIF,
            EKLEYEN_ID, EKLEME_ZAMANI
          )
          VALUES (
            @NEW_BANKA_ID, @HESAP_NO, @HESAP_ADI, @IBAN, @SUBE_ADI, @BANKA_ADI_ID,
            @E_FATURADA_GOZUKSUN, @MUH_HESAP_KODLARI, @DEVIR, @AKTIF,
            @KULLANICI_ID, GETDATE()
          );
        `);
      }
    }

    const saved = await this.getBankaById(savedId, dbContext);
    if (!saved) throw ApiError.internal("Banka hesabı kaydedildi ancak okunamadı.");
    return saved;
  }

  public static async deleteBanka(
    bankaId: number,
    kullaniciId?: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<boolean> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureTables(pool);

    // Hareket kontrolü
    const hareketCount = await pool.request()
      .input("BANKA_ID", sql.Int, bankaId)
      .query(`SELECT COUNT(1) as cnt FROM TODVZ_BANKA_HAREKET WHERE BANKA_ID = @BANKA_ID`);
    if ((hareketCount.recordset?.[0]?.cnt || 0) > 0) {
      throw ApiError.badRequest("Bu banka hesabına ait hareket kayıtları bulunmaktadır, doğrudan silinemez.");
    }

    await pool.request()
      .input("BANKA_ID", sql.Int, bankaId)
      .query(`DELETE FROM TODVZ_BANKA WHERE BANKA_ID = @BANKA_ID`);

    return true;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // D - BANKA HESAP HAREKETLERİ & SATIRLARI CRUD
  // ═══════════════════════════════════════════════════════════════════════════

  public static async listHareketler(
    filter?: {
      bankaId?: number;
      cariKartId?: number;
      vezneId?: number;
      islemTipi?: number;
      baslangicTarihi?: string;
      bitisTarihi?: string;
      search?: string;
      limit?: number;
      durbun?: FisDurbunFiltre;
      kendi?: KendiKayit | null;
    },
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<BankaHareketModel[]> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureTables(pool);

    const durbunVar = durbunFiltresiVar(filter?.durbun);
    const topLimit = filter?.limit && filter.limit > 0 ? filter.limit : 2000;
    let query = `
      SELECT TOP (${topLimit})
        h.BANKA_HAREKET_ID,
        h.ISLEM_TIPI,
        h.BANKA_ID,
        b.HESAP_NO AS BANKA_HESAP_NO,
        b.HESAP_ADI AS BANKA_HESAP_ADI,
        b.IBAN AS BANKA_IBAN,
        h.HEDEF_BANKA_ID,
        b2.HESAP_NO AS HEDEF_BANKA_HESAP_NO,
        b2.HESAP_ADI AS HEDEF_BANKA_HESAP_ADI,
        h.CARI_KART_ID,
        c.KOD AS CARI_KOD,
        c.AD AS CARI_UNVAN,
        h.VEZNE_ID,
        v.KOD AS VEZNE_KOD,
        v.AD AS VEZNE_AD,
        h.TARIH,
        h.BELGE_NO,
        h.ACIKLAMA,
        h.IPTAL,
        h.IPTAL_TARIHI,
        h.EKLEYEN_ID,
        h.EKLEME_ZAMANI,
        h.GUNCELLEYEN_ID,
        h.GUNCELLEME_ZAMANI,
        ISNULL((
          SELECT SUM(s.TUTAR_TL) FROM TODVZ_BANKA_HAREKET_SATIRI s WHERE s.BANKA_HAREKET_ID = h.BANKA_HAREKET_ID
        ), 0) AS TOPLAM_TUTAR_TL,
        ISNULL((
          SELECT SUM(s.MEBLAG) FROM TODVZ_BANKA_HAREKET_SATIRI s WHERE s.BANKA_HAREKET_ID = h.BANKA_HAREKET_ID
        ), 0) AS TOPLAM_MEBLAG
      FROM TODVZ_BANKA_HAREKET h
      LEFT JOIN TODVZ_BANKA b ON b.BANKA_ID = h.BANKA_ID
      LEFT JOIN TODVZ_BANKA b2 ON b2.BANKA_ID = h.HEDEF_BANKA_ID
      LEFT JOIN TODVZ_CARI_KART c ON c.CARI_KART_ID = h.CARI_KART_ID
      LEFT JOIN TODVZ_VEZNE v ON v.VEZNE_ID = h.VEZNE_ID
      WHERE 1=1
    `;

    const req = pool.request();

    if (filter?.bankaId) {
      query += ` AND h.BANKA_ID = @BANKA_ID`;
      req.input("BANKA_ID", sql.Int, filter.bankaId);
    }
    if (filter?.cariKartId) {
      query += ` AND h.CARI_KART_ID = @CARI_KART_ID`;
      req.input("CARI_KART_ID", sql.Int, filter.cariKartId);
    }
    if (filter?.vezneId) {
      query += ` AND h.VEZNE_ID = @VEZNE_ID`;
      req.input("VEZNE_ID", sql.Int, filter.vezneId);
    }
    if (filter?.islemTipi !== undefined && filter.islemTipi !== null) {
      query += ` AND h.ISLEM_TIPI = @ISLEM_TIPI`;
      req.input("ISLEM_TIPI", sql.TinyInt, filter.islemTipi);
    }
    if (filter?.baslangicTarihi) {
      query += ` AND h.TARIH >= @BASLANGIC`;
      req.input("BASLANGIC", sql.DateTime, new Date(filter.baslangicTarihi));
    }
    if (filter?.bitisTarihi) {
      query += ` AND h.TARIH <= @BITIS`;
      req.input("BITIS", sql.DateTime, new Date(filter.bitisTarihi));
    }
    if (filter?.search && filter.search.trim()) {
      query += ` AND (
        h.BELGE_NO LIKE @SEARCH OR
        h.ACIKLAMA LIKE @SEARCH OR
        b.HESAP_ADI LIKE @SEARCH OR
        c.AD LIKE @SEARCH OR
        v.AD LIKE @SEARCH
      )`;
      req.input("SEARCH", sql.VarChar(100), `%${filter.search.trim()}%`);
    }

    // Dürbün gelişmiş filtresi (docs/FIS_TARIH_VE_DURBUN_YOL_HARITASI.md D1–D4, §5): sınır en yeni kayıtlardan kesilir
    if (durbunVar) {
      const k = fisDurbunKosullari(filter?.durbun, BANKA_DURBUN_KOLONLARI);
      query += k.sql;
      durbunParametreleriniBagla(req, k.parametreler);
    }

    const kendiKosul = kendiKayitKosulu(req, "h", filter?.kendi); // kendi kayıtları yetkisi (ortak alan denetimi 19.11.2026)
    if (kendiKosul) query += ` AND ${kendiKosul}`;
    query += durbunVar ? ` ORDER BY h.TARIH DESC, h.BANKA_HAREKET_ID DESC` : ` ORDER BY h.TARIH ASC, h.BANKA_HAREKET_ID ASC`;

    const res = await req.query(query);
    const headers = res.recordset || [];
    if (!headers.length) return [];

    const hareketIds = headers.map((h: any) => h.BANKA_HAREKET_ID);

    // Satırları çekelim
    const satirlarRes = await pool.request().query(`
      SELECT 
        s.BANKA_HAREKET_ID,
        s.SATIR_NO,
        s.PARA_ID,
        p.KOD AS PARA_KODU,
        p.AD AS PARA_ADI,
        s.MEBLAG,
        s.KUR,
        s.GISE_KURU,
        s.TUTAR_TL,
        s.ACIKLAMA
      FROM TODVZ_BANKA_HAREKET_SATIRI s
      LEFT JOIN TODVZ_PARA p ON p.PARA_ID = s.PARA_ID
      WHERE s.BANKA_HAREKET_ID IN (${hareketIds.join(",")})
      ORDER BY s.BANKA_HAREKET_ID ASC, s.SATIR_NO ASC
    `);

    const satirlarMap = new Map<number, BankaHareketSatiriModel[]>();
    for (const s of satirlarRes.recordset || []) {
      const arr = satirlarMap.get(s.BANKA_HAREKET_ID) || [];
      arr.push({
        bankaHareketId: s.BANKA_HAREKET_ID,
        satirNo: s.SATIR_NO,
        paraId: s.PARA_ID,
        paraKodu: (s.PARA_KODU || "TL").trim(),
        paraAdi: (s.PARA_ADI || "").trim(),
        meblag: Number(s.MEBLAG) || 0,
        kur: Number(s.KUR) || 1,
        giseKuru: Number(s.GISE_KURU) || 1,
        tutarTl: Number(s.TUTAR_TL) || 0,
        aciklama: s.ACIKLAMA || null,
      });
      satirlarMap.set(s.BANKA_HAREKET_ID, arr);
    }

    return headers.map((h: any) => ({
      bankaHareketId: h.BANKA_HAREKET_ID,
      islemTipi: Number(h.ISLEM_TIPI),
      bankaId: h.BANKA_ID,
      bankaHesapNo: h.BANKA_HESAP_NO ? h.BANKA_HESAP_NO.trim() : "",
      bankaHesapAdi: h.BANKA_HESAP_ADI ? h.BANKA_HESAP_ADI.trim() : "",
      bankaIban: h.BANKA_IBAN ? h.BANKA_IBAN.trim() : "",
      hedefBankaId: h.HEDEF_BANKA_ID || null,
      hedefBankaHesapNo: h.HEDEF_BANKA_HESAP_NO ? h.HEDEF_BANKA_HESAP_NO.trim() : null,
      hedefBankaHesapAdi: h.HEDEF_BANKA_HESAP_ADI ? h.HEDEF_BANKA_HESAP_ADI.trim() : null,
      cariKartId: h.CARI_KART_ID || null,
      cariKod: h.CARI_KOD ? h.CARI_KOD.trim() : null,
      cariUnvan: h.CARI_UNVAN ? h.CARI_UNVAN.trim() : null,
      vezneId: h.VEZNE_ID || null,
      vezneKod: h.VEZNE_KOD ? h.VEZNE_KOD.trim() : null,
      vezneAd: h.VEZNE_AD ? h.VEZNE_AD.trim() : null,
      tarih: h.TARIH ? new Date(h.TARIH).toISOString() : new Date().toISOString(),
      belgeNo: h.BELGE_NO ? h.BELGE_NO.trim() : null,
      aciklama: h.ACIKLAMA ? h.ACIKLAMA.trim() : null,
      iptal: Boolean(h.IPTAL),
      iptalTarihi: h.IPTAL_TARIHI ? new Date(h.IPTAL_TARIHI).toISOString() : null,
      toplamTutarTl: Number(h.TOPLAM_TUTAR_TL) || 0,
      toplamMeblag: Number(h.TOPLAM_MEBLAG) || 0,
      ekleyenId: h.EKLEYEN_ID,
      eklemeZamani: h.EKLEME_ZAMANI ? new Date(h.EKLEME_ZAMANI).toISOString() : null,
      guncelleyenId: h.GUNCELLEYEN_ID,
      guncellemeZamani: h.GUNCELLEME_ZAMANI ? new Date(h.GUNCELLEME_ZAMANI).toISOString() : null,
      satirlar: satirlarMap.get(h.BANKA_HAREKET_ID) || [],
    }));
  }

  /**
   * Fişlerin Hesap (banka) ödeme satırları, banka hareketi biçiminde (docs/EBANKA_MUHASEBELESTIRME_YOL_HARITASI.md M17): sarraf fişi
   * (TODVZ_ODEME_SATIRI) ve perakende / ticari fiş (TODVZ_FATURA_ODEME). Eşleşme ve giriş / çıkış yönü listBankalar'daki bakiye
   * hesabıyla aynı: sarraf satış ve perakende FATURA_TIPI 1 giriş, sarraf alış ve FATURA_TIPI 2 çıkış. Yeni kayıt yazılmaz.
   * Kimlik çakışmasın diye bankaHareketId eksi sayıdır (sarraf çift, perakende tek).
   */
  public static async listFisBankaSatirlari(
    filter?: { bankaId?: number; baslangicTarihi?: string; bitisTarihi?: string; limit?: number },
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<BankaHareketModel[]> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    const limit = filter?.limit && filter.limit > 0 ? Math.min(filter.limit, 5000) : 200;
    const kosul = (tarihKolonu: string) =>
      `${filter?.bankaId ? " AND b.BANKA_ID = @BANKA_ID" : ""}${filter?.baslangicTarihi ? ` AND ${tarihKolonu} >= @BASLANGIC` : ""}${filter?.bitisTarihi ? ` AND ${tarihKolonu} <= @BITIS` : ""}`;
    const istek = () => {
      const r = pool.request().input("LIMIT", sql.Int, limit);
      if (filter?.bankaId) r.input("BANKA_ID", sql.Int, filter.bankaId);
      if (filter?.baslangicTarihi) r.input("BASLANGIC", sql.DateTime, new Date(filter.baslangicTarihi));
      if (filter?.bitisTarihi) r.input("BITIS", sql.DateTime, new Date(filter.bitisTarihi));
      return r;
    };
    const tablolar = (await pool.request().query(`
      SELECT OBJECT_ID('dbo.TODVZ_ODEME_SATIRI') AS ODEME, OBJECT_ID('dbo.TODVZ_SARRAF_FISI') AS SARRAF,
             OBJECT_ID('dbo.TODVZ_FATURA_ODEME') AS FATURA_ODEME, OBJECT_ID('dbo.TODVZ_FATURA') AS FATURA,
             COL_LENGTH('dbo.TODVZ_FATURA', 'FIS_KAYNAGI') AS FIS_KAYNAGI,
             COL_LENGTH('dbo.TODVZ_ODEME_SATIRI', 'CARI_KART_ID') AS ODEME_CARI,
             COL_LENGTH('dbo.TODVZ_FATURA_ODEME', 'CARI_KART_ID') AS FATURA_ODEME_CARI`)).recordset[0] || {};
    const iptalKolonu = await kuyumIptalKolonlari(pool); // iptal edilen sarraf / perakende fişi listelenmez (göç 056)

    const satirlar: BankaHareketModel[] = [];
    const ekle = (r: any, kaynak: "sarraf" | "perakende" | "ticari", giris: boolean, id: number, fisAdi: string) => {
      const tutar = Number(r.TUTAR) || 0;
      satirlar.push({
        bankaHareketId: id,
        islemTipi: giris ? 0 : 1,
        bankaId: r.BANKA_ID,
        bankaHesapNo: r.HESAP_NO ? String(r.HESAP_NO).trim() : "",
        bankaHesapAdi: r.HESAP_ADI ? String(r.HESAP_ADI).trim() : "",
        bankaIban: r.IBAN ? String(r.IBAN).trim() : "",
        cariKartId: r.CARI_KART_ID || null,
        cariKod: r.CARI_KOD ? String(r.CARI_KOD).trim() : null,
        cariUnvan: r.CARI_UNVAN ? String(r.CARI_UNVAN).trim() : null,
        vezneId: r.VEZNE_ID || null,
        vezneKod: r.VEZNE_KOD ? String(r.VEZNE_KOD).trim() : null,
        vezneAd: r.VEZNE_AD ? String(r.VEZNE_AD).trim() : null,
        tarih: r.TARIH ? new Date(r.TARIH).toISOString() : new Date().toISOString(),
        belgeNo: r.FIS_NO ? String(r.FIS_NO).trim() : null,
        aciklama: `${fisAdi} ${giris ? "(giriş)" : "(çıkış)"}`,
        iptal: false,
        iptalTarihi: null,
        toplamTutarTl: tutar,
        toplamMeblag: tutar,
        ekleyenId: null,
        eklemeZamani: r.EKLEME_ZAMANI ? new Date(r.EKLEME_ZAMANI).toISOString() : null,
        guncelleyenId: null,
        guncellemeZamani: null,
        satirlar: [{ bankaHareketId: id, satirNo: 1, paraId: 0, paraKodu: "TL", paraAdi: "TÜRK LİRASI", meblag: tutar, kur: 1, giseKuru: 1, tutarTl: tutar, aciklama: null }],
        kaynak,
        kaynakFisId: r.FIS_ID,
      });
    };

    // Eski şemada ödeme satırında CARI_KART_ID (Hesap satırının bankası) yoksa o kaynak atlanır
    if (tablolar.ODEME && tablolar.SARRAF && tablolar.ODEME_CARI) {
      const res = await istek().query(`
        SELECT TOP (@LIMIT) os.SARRAF_FISI_ID AS FIS_ID, os.SATIR_NO, sf.TIP, sf.TARIH, sf.FIS_NO, os.TUTAR, sf.EKLEME_ZAMANI,
          b.BANKA_ID, b.HESAP_NO, b.HESAP_ADI, b.IBAN, sf.CARI_KART_ID, c.KOD AS CARI_KOD,
          COALESCE(NULLIF(LTRIM(RTRIM(sf.UNVAN)), ''), c.AD) AS CARI_UNVAN, sf.VEZNE_ID, v.KOD AS VEZNE_KOD, v.AD AS VEZNE_AD
        FROM TODVZ_ODEME_SATIRI os
        JOIN TODVZ_SARRAF_FISI sf ON sf.SARRAF_FISI_ID = os.SARRAF_FISI_ID
        JOIN TODVZ_BANKA b ON (os.CARI_KART_ID = b.BANKA_ID OR os.POS_CIHAZI_ID = b.BANKA_ID)
        LEFT JOIN TODVZ_CARI_KART c ON c.CARI_KART_ID = sf.CARI_KART_ID
        LEFT JOIN TODVZ_VEZNE v ON v.VEZNE_ID = sf.VEZNE_ID
        WHERE os.ODEME_ARACI_TURU = 3${kosul("sf.TARIH")}${iptalsizVe(iptalKolonu.sarraf, "sf")}
        ORDER BY sf.TARIH DESC, os.SARRAF_FISI_ID DESC, os.SATIR_NO`);
      for (const r of res.recordset || []) {
        const satis = Number(r.TIP) === 1;
        ekle(r, "sarraf", satis, -((Number(r.FIS_ID) * 100 + Number(r.SATIR_NO)) * 2), satis ? "Sarraf satış fişi" : "Sarraf alış fişi");
      }
    }

    if (tablolar.FATURA_ODEME && tablolar.FATURA && tablolar.FATURA_ODEME_CARI) {
      const res = await istek().query(`
        SELECT TOP (@LIMIT) fo.FATURA_ID AS FIS_ID, fo.SATIR_NO, fat.FATURA_TIPI, fat.TARIH, fat.FATURA_NO AS FIS_NO, fo.TUTAR, NULL AS EKLEME_ZAMANI,
          ${tablolar.FIS_KAYNAGI ? "ISNULL(fat.FIS_KAYNAGI, 0)" : "0"} AS FIS_KAYNAGI,
          b.BANKA_ID, b.HESAP_NO, b.HESAP_ADI, b.IBAN, fat.CARI_KART_ID, c.KOD AS CARI_KOD,
          COALESCE(NULLIF(LTRIM(RTRIM(fat.ALICI_UNVAN)), ''), c.AD) AS CARI_UNVAN, fat.VEZNE_ID, v.KOD AS VEZNE_KOD, v.AD AS VEZNE_AD
        FROM TODVZ_FATURA_ODEME fo
        JOIN TODVZ_FATURA fat ON fat.FATURA_ID = fo.FATURA_ID
        JOIN TODVZ_BANKA b ON (fo.CARI_KART_ID = b.BANKA_ID OR fo.POS_CIHAZI_ID = b.BANKA_ID)
        LEFT JOIN TODVZ_CARI_KART c ON c.CARI_KART_ID = fat.CARI_KART_ID
        LEFT JOIN TODVZ_VEZNE v ON v.VEZNE_ID = fat.VEZNE_ID
        WHERE fo.ODEME_ARACI_TURU = 3 AND fat.FATURA_TIPI IN (1, 2)${kosul("fat.TARIH")}${iptalsizVe(iptalKolonu.fatura, "fat")}
        ORDER BY fat.TARIH DESC, fo.FATURA_ID DESC, fo.SATIR_NO`);
      for (const r of res.recordset || []) {
        const giris = Number(r.FATURA_TIPI) === 1;
        const ticari = Number(r.FIS_KAYNAGI) === 1;
        ekle(r, ticari ? "ticari" : "perakende", giris, -((Number(r.FIS_ID) * 100 + Number(r.SATIR_NO)) * 2 + 1),
          ticari ? "Ticari satış fişi" : giris ? "Perakende satış fişi" : "Perakende alış fişi");
      }
    }
    return satirlar;
  }

  public static async getHareketById(
    bankaHareketId: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<BankaHareketModel | null> {
    const list = await this.listHareketler({ search: undefined, limit: 1 }, dbContext);
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    const res = await pool.request()
      .input("ID", sql.Int, bankaHareketId)
      .query(`SELECT TOP 1 BANKA_HAREKET_ID FROM TODVZ_BANKA_HAREKET WHERE BANKA_HAREKET_ID = @ID`);
    if (!res.recordset?.length) return null;

    const fullList = await this.listHareketler({ limit: 1 }, dbContext);
    const exactQuery = await pool.request().input("ID", sql.Int, bankaHareketId).query(`
      SELECT 
        h.BANKA_HAREKET_ID, h.ISLEM_TIPI, h.BANKA_ID, b.HESAP_NO AS BANKA_HESAP_NO,
        b.HESAP_ADI AS BANKA_HESAP_ADI, b.IBAN AS BANKA_IBAN, h.HEDEF_BANKA_ID,
        b2.HESAP_NO AS HEDEF_BANKA_HESAP_NO, b2.HESAP_ADI AS HEDEF_BANKA_HESAP_ADI, h.CARI_KART_ID,
        c.KOD AS CARI_KOD, c.AD AS CARI_UNVAN, h.VEZNE_ID, v.KOD AS VEZNE_KOD,
        v.AD AS VEZNE_AD, h.TARIH, h.BELGE_NO, h.ACIKLAMA, h.IPTAL, h.IPTAL_TARIHI,
        h.EKLEYEN_ID, h.EKLEME_ZAMANI, h.GUNCELLEYEN_ID, h.GUNCELLEME_ZAMANI
      FROM TODVZ_BANKA_HAREKET h
      LEFT JOIN TODVZ_BANKA b ON b.BANKA_ID = h.BANKA_ID
      LEFT JOIN TODVZ_BANKA b2 ON b2.BANKA_ID = h.HEDEF_BANKA_ID
      LEFT JOIN TODVZ_CARI_KART c ON c.CARI_KART_ID = h.CARI_KART_ID
      LEFT JOIN TODVZ_VEZNE v ON v.VEZNE_ID = h.VEZNE_ID
      WHERE h.BANKA_HAREKET_ID = @ID
    `);
    if (!exactQuery.recordset?.length) return null;
    const h = exactQuery.recordset[0];

    const satirlarRes = await pool.request().input("ID", sql.Int, bankaHareketId).query(`
      SELECT 
        s.BANKA_HAREKET_ID, s.SATIR_NO, s.PARA_ID, p.KOD AS PARA_KODU,
        p.AD AS PARA_ADI, s.MEBLAG, s.KUR, s.GISE_KURU, s.TUTAR_TL, s.ACIKLAMA
      FROM TODVZ_BANKA_HAREKET_SATIRI s
      LEFT JOIN TODVZ_PARA p ON p.PARA_ID = s.PARA_ID
      WHERE s.BANKA_HAREKET_ID = @ID
      ORDER BY s.SATIR_NO ASC
    `);

    const satirlar: BankaHareketSatiriModel[] = (satirlarRes.recordset || []).map((s: any) => ({
      bankaHareketId: s.BANKA_HAREKET_ID,
      satirNo: s.SATIR_NO,
      paraId: s.PARA_ID,
      paraKodu: (s.PARA_KODU || "TL").trim(),
      paraAdi: (s.PARA_ADI || "").trim(),
      meblag: Number(s.MEBLAG) || 0,
      kur: Number(s.KUR) || 1,
      giseKuru: Number(s.GISE_KURU) || 1,
      tutarTl: Number(s.TUTAR_TL) || 0,
      aciklama: s.ACIKLAMA || null,
    }));

    return {
      bankaHareketId: h.BANKA_HAREKET_ID,
      islemTipi: Number(h.ISLEM_TIPI),
      bankaId: h.BANKA_ID,
      bankaHesapNo: h.BANKA_HESAP_NO ? h.BANKA_HESAP_NO.trim() : "",
      bankaHesapAdi: h.BANKA_HESAP_ADI ? h.BANKA_HESAP_ADI.trim() : "",
      bankaIban: h.BANKA_IBAN ? h.BANKA_IBAN.trim() : "",
      hedefBankaId: h.HEDEF_BANKA_ID || null,
      hedefBankaHesapNo: h.HEDEF_BANKA_HESAP_NO ? h.HEDEF_BANKA_HESAP_NO.trim() : null,
      hedefBankaHesapAdi: h.HEDEF_BANKA_HESAP_ADI ? h.HEDEF_BANKA_HESAP_ADI.trim() : null,
      cariKartId: h.CARI_KART_ID || null,
      cariKod: h.CARI_KOD ? h.CARI_KOD.trim() : null,
      cariUnvan: h.CARI_UNVAN ? h.CARI_UNVAN.trim() : null,
      vezneId: h.VEZNE_ID || null,
      vezneKod: h.VEZNE_KOD ? h.VEZNE_KOD.trim() : null,
      vezneAd: h.VEZNE_AD ? h.VEZNE_AD.trim() : null,
      tarih: h.TARIH ? new Date(h.TARIH).toISOString() : new Date().toISOString(),
      belgeNo: h.BELGE_NO ? h.BELGE_NO.trim() : null,
      aciklama: h.ACIKLAMA ? h.ACIKLAMA.trim() : null,
      iptal: Boolean(h.IPTAL),
      iptalTarihi: h.IPTAL_TARIHI ? new Date(h.IPTAL_TARIHI).toISOString() : null,
      toplamTutarTl: satirlar.reduce((s, r) => s + r.tutarTl, 0),
      toplamMeblag: satirlar.reduce((s, r) => s + r.meblag, 0),
      ekleyenId: h.EKLEYEN_ID,
      eklemeZamani: h.EKLEME_ZAMANI ? new Date(h.EKLEME_ZAMANI).toISOString() : null,
      guncelleyenId: h.GUNCELLEYEN_ID,
      guncellemeZamani: h.GUNCELLEME_ZAMANI ? new Date(h.GUNCELLEME_ZAMANI).toISOString() : null,
      satirlar,
    };
  }

  public static async saveHareket(
    dto: SaveBankaHareketDto,
    kullaniciId?: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<BankaHareketModel> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureTables(pool);

    const isUpdate = dto.bankaHareketId !== undefined && dto.bankaHareketId !== null && Number(dto.bankaHareketId) > 0;
    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      let savedId: number;
      const headerReq = new sql.Request(transaction);

      let effectiveBankaId = Number(dto.bankaId);

      // ─── BANKA_ID Geçerliliği & FK Doğrulama ──────────────────────────────
      const checkBankaReq = new sql.Request(transaction);
      checkBankaReq.input("CHK_BID", sql.Int, effectiveBankaId);
      const checkBankaRes = await checkBankaReq.query(`
        SELECT TOP 1 BANKA_ID FROM TODVZ_BANKA WHERE BANKA_ID = @CHK_BID
      `);

      if (!checkBankaRes.recordset?.[0]) {
        let foundExistingId: number | null = null;

        // 1. Hesap No ile TODVZ_BANKA içinde ara
        if (dto.bankaHesapNo && dto.bankaHesapNo.trim()) {
          const matchNoRes = await new sql.Request(transaction)
            .input("MATCH_NO", sql.VarChar(50), dto.bankaHesapNo.trim())
            .query(`SELECT TOP 1 BANKA_ID FROM TODVZ_BANKA WHERE HESAP_NO = @MATCH_NO`);
          if (matchNoRes.recordset?.[0]?.BANKA_ID) {
            foundExistingId = Number(matchNoRes.recordset[0].BANKA_ID);
          }
        }

        // 2. Hesap Adı ile TODVZ_BANKA içinde ara
        if (!foundExistingId && dto.bankaHesapAdi && dto.bankaHesapAdi.trim()) {
          const matchAdiRes = await new sql.Request(transaction)
            .input("MATCH_ADI", sql.VarChar(200), dto.bankaHesapAdi.trim())
            .query(`SELECT TOP 1 BANKA_ID FROM TODVZ_BANKA WHERE HESAP_ADI = @MATCH_ADI`);
          if (matchAdiRes.recordset?.[0]?.BANKA_ID) {
            foundExistingId = Number(matchAdiRes.recordset[0].BANKA_ID);
          }
        }

        if (foundExistingId) {
          effectiveBankaId = foundExistingId;
        } else {
          // 3. TODVZ_BANKA içinde hesap kartı yoksa, TODVZ_CARI_KART veya verilen bilgilerle otomatik kart aç:
          let yeniHesapNo = (dto.bankaHesapNo || "").trim();
          let yeniHesapAdi = (dto.bankaHesapAdi || "").trim();
          let yeniIban: string | null = null;

          if (!yeniHesapNo || !yeniHesapAdi) {
            const cariBankaRes = await new sql.Request(transaction)
              .input("CARI_BID", sql.Int, effectiveBankaId)
              .query(`SELECT TOP 1 KOD, AD, UNVAN, IBAN FROM TODVZ_CARI_KART WHERE CARI_KART_ID = @CARI_BID`);
            if (cariBankaRes.recordset?.[0]) {
              yeniHesapNo = yeniHesapNo || (cariBankaRes.recordset[0].KOD || "").trim();
              yeniHesapAdi = yeniHesapAdi || (cariBankaRes.recordset[0].UNVAN || cariBankaRes.recordset[0].AD || "").trim();
              yeniIban = cariBankaRes.recordset[0].IBAN ? String(cariBankaRes.recordset[0].IBAN).trim() : null;
            }
          }

          if (!yeniHesapNo) yeniHesapNo = "102.01.001";
          if (!yeniHesapAdi) yeniHesapAdi = "Banka Ticari TL Hesabı";

          const checkIdentity = await new sql.Request(transaction).query(`
            SELECT COLUMNPROPERTY(OBJECT_ID('TODVZ_BANKA'), 'BANKA_ID', 'IsIdentity') AS IsIdentity
          `);
          const isIdentity = checkIdentity.recordset?.[0]?.IsIdentity === 1;

          if (isIdentity) {
            const insRes = await new sql.Request(transaction)
              .input("HNO", sql.VarChar(50), yeniHesapNo)
              .input("HADI", sql.VarChar(200), yeniHesapAdi)
              .input("IBAN", sql.VarChar(34), yeniIban)
              .input("UID", sql.Int, kullaniciId || 1)
              .query(`
                INSERT INTO TODVZ_BANKA (HESAP_NO, HESAP_ADI, IBAN, DEVIR, AKTIF, EKLEYEN_ID, EKLEME_ZAMANI)
                VALUES (@HNO, @HADI, @IBAN, 0, 1, @UID, GETDATE());
                SELECT SCOPE_IDENTITY() AS [NEW_ID];
              `);
            const createdId = Number(insRes.recordset?.[0]?.NEW_ID);
            if (createdId > 0) {
              effectiveBankaId = createdId;
            }
          } else {
            const nextIdRes = await new sql.Request(transaction).query(`
              SELECT ISNULL(MAX(BANKA_ID), 0) + 1 AS [NEXT_ID] FROM TODVZ_BANKA
            `);
            const nextId = Number(nextIdRes.recordset?.[0]?.NEXT_ID) || 1;
            await new sql.Request(transaction)
              .input("NEW_BANKA_ID", sql.Int, nextId)
              .input("HNO", sql.VarChar(50), yeniHesapNo)
              .input("HADI", sql.VarChar(200), yeniHesapAdi)
              .input("IBAN", sql.VarChar(34), yeniIban)
              .input("UID", sql.Int, kullaniciId || 1)
              .query(`
                INSERT INTO TODVZ_BANKA (BANKA_ID, HESAP_NO, HESAP_ADI, IBAN, DEVIR, AKTIF, EKLEYEN_ID, EKLEME_ZAMANI)
                VALUES (@NEW_BANKA_ID, @HNO, @HADI, @IBAN, 0, 1, @UID, GETDATE());
              `);
            effectiveBankaId = nextId;
          }

          // Son garanti kontrol: Eğer hala geçerli değilse tablodaki ilk kaydı al
          const finalBankaCheck = await new sql.Request(transaction)
            .input("FBID", sql.Int, effectiveBankaId)
            .query(`SELECT TOP 1 BANKA_ID FROM TODVZ_BANKA WHERE BANKA_ID = @FBID`);
          if (!finalBankaCheck.recordset?.[0]?.BANKA_ID) {
            const fallbackBanka = await new sql.Request(transaction).query(`
              SELECT TOP 1 BANKA_ID FROM TODVZ_BANKA ORDER BY BANKA_ID ASC
            `);
            if (fallbackBanka.recordset?.[0]?.BANKA_ID) {
              effectiveBankaId = Number(fallbackBanka.recordset[0].BANKA_ID);
            }
          }
        }
      }

      // ─── CARI_KART_ID Doğrulama ──────────────────────────────────────────
      let effectiveCariId = dto.cariKartId ? Number(dto.cariKartId) : null;
      if (effectiveCariId) {
        const checkCari = await new sql.Request(transaction)
          .input("CHK_CID", sql.Int, effectiveCariId)
          .query(`SELECT TOP 1 CARI_KART_ID FROM TODVZ_CARI_KART WHERE CARI_KART_ID = @CHK_CID`);
        if (!checkCari.recordset?.[0]) {
          effectiveCariId = null;
        }
      }

      // ─── VEZNE_ID Doğrulama ───────────────────────────────────────────────
      let effectiveVezneId = dto.vezneId ? Number(dto.vezneId) : null;
      if (effectiveVezneId) {
        const checkVezne = await new sql.Request(transaction)
          .input("CHK_VID", sql.Int, effectiveVezneId)
          .query(`SELECT TOP 1 VEZNE_ID FROM TODVZ_VEZNE WHERE VEZNE_ID = @CHK_VID`);
        if (!checkVezne.recordset?.[0]) {
          effectiveVezneId = null;
        }
      }

      const isVirmanTip = Number(dto.islemTipi) === 4;
      const effectiveHedefBankaId = isVirmanTip && dto.hedefBankaId && Number(dto.hedefBankaId) > 0 ? Number(dto.hedefBankaId) : null;
      headerReq.input("ISLEM_TIPI", sql.TinyInt, Number(dto.islemTipi) || 0);
      headerReq.input("BANKA_ID", sql.Int, effectiveBankaId);
      headerReq.input("HEDEF_BANKA_ID", sql.Int, effectiveHedefBankaId);
      headerReq.input("CARI_KART_ID", sql.Int, isVirmanTip ? null : effectiveCariId);
      headerReq.input("VEZNE_ID", sql.Int, effectiveVezneId);
      const parseDuvarTarih = (raw?: string): Date => {
        if (!raw) {
          const now = new Date();
          const tr = new Date(now.toLocaleString("en-US", { timeZone: "Europe/Istanbul" }));
          return new Date(Date.UTC(tr.getFullYear(), tr.getMonth(), tr.getDate(), tr.getHours(), tr.getMinutes(), tr.getSeconds()));
        }
        const s = String(raw).trim();
        const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
        if (m) {
          return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)));
        }
        const d = new Date(s);
        return Number.isNaN(d.getTime()) ? new Date() : d;
      };
      headerReq.input("TARIH", sql.DateTime, parseDuvarTarih(dto.tarih));
      headerReq.input("BELGE_NO", sql.VarChar(50), dto.belgeNo ? dto.belgeNo.trim() : null);
      headerReq.input("ACIKLAMA", sql.VarChar(250), dto.aciklama ? dto.aciklama.trim() : null);
      headerReq.input("KULLANICI_ID", sql.Int, kullaniciId || 1);

      if (isUpdate) {
        savedId = Number(dto.bankaHareketId);
        headerReq.input("BANKA_HAREKET_ID", sql.Int, savedId);
        await headerReq.query(`
          UPDATE TODVZ_BANKA_HAREKET
          SET
            ISLEM_TIPI = @ISLEM_TIPI,
            BANKA_ID = @BANKA_ID,
            HEDEF_BANKA_ID = @HEDEF_BANKA_ID,
            CARI_KART_ID = @CARI_KART_ID,
            VEZNE_ID = @VEZNE_ID,
            TARIH = @TARIH,
            BELGE_NO = @BELGE_NO,
            ACIKLAMA = @ACIKLAMA,
            GUNCELLEYEN_ID = @KULLANICI_ID,
            GUNCELLEME_ZAMANI = GETDATE()
          WHERE BANKA_HAREKET_ID = @BANKA_HAREKET_ID
        `);

        // Eski satırları silelim
        const delReq = new sql.Request(transaction);
        delReq.input("BANKA_HAREKET_ID", sql.Int, savedId);
        await delReq.query(`DELETE FROM TODVZ_BANKA_HAREKET_SATIRI WHERE BANKA_HAREKET_ID = @BANKA_HAREKET_ID`);
      } else {
        const checkIdentity = await new sql.Request(transaction).query(`
          SELECT COLUMNPROPERTY(OBJECT_ID('TODVZ_BANKA_HAREKET'), 'BANKA_HAREKET_ID', 'IsIdentity') AS IsIdentity
        `);
        const isIdentity = checkIdentity.recordset?.[0]?.IsIdentity === 1;

        if (isIdentity) {
          const insertRes = await headerReq.query(`
            INSERT INTO TODVZ_BANKA_HAREKET (
              ISLEM_TIPI, BANKA_ID, HEDEF_BANKA_ID, CARI_KART_ID, VEZNE_ID,
              TARIH, BELGE_NO, ACIKLAMA, IPTAL,
              EKLEYEN_ID, EKLEME_ZAMANI
            )
            VALUES (
              @ISLEM_TIPI, @BANKA_ID, @HEDEF_BANKA_ID, @CARI_KART_ID, @VEZNE_ID,
              @TARIH, @BELGE_NO, @ACIKLAMA, 0,
              @KULLANICI_ID, GETDATE()
            );
            SELECT SCOPE_IDENTITY() AS [NEW_ID];
          `);
          savedId = Number(insertRes.recordset?.[0]?.NEW_ID);
        } else {
          const nextIdRes = await new sql.Request(transaction).query(`
            SELECT ISNULL(MAX(BANKA_HAREKET_ID), 0) + 1 AS [NEXT_ID] FROM TODVZ_BANKA_HAREKET
          `);
          savedId = Number(nextIdRes.recordset?.[0]?.NEXT_ID);
          headerReq.input("NEW_HAREKET_ID", sql.Int, savedId);
          await headerReq.query(`
            INSERT INTO TODVZ_BANKA_HAREKET (
              BANKA_HAREKET_ID, ISLEM_TIPI, BANKA_ID, HEDEF_BANKA_ID, CARI_KART_ID, VEZNE_ID,
              TARIH, BELGE_NO, ACIKLAMA, IPTAL,
              EKLEYEN_ID, EKLEME_ZAMANI
            )
            VALUES (
              @NEW_HAREKET_ID, @ISLEM_TIPI, @BANKA_ID, @HEDEF_BANKA_ID, @CARI_KART_ID, @VEZNE_ID,
              @TARIH, @BELGE_NO, @ACIKLAMA, 0,
              @KULLANICI_ID, GETDATE()
            );
          `);
        }
      }

      // Satırları ekleyelim (satirlar boş ise doğrudan meblag alanından 1 satır oluştur)
      let satirlarToSave = dto.satirlar || [];
      if (satirlarToSave.length === 0 && (dto as any).meblag !== undefined && Number((dto as any).meblag) > 0) {
        satirlarToSave = [{
          paraId: (dto as any).paraId || 1,
          meblag: Number((dto as any).meblag),
          kur: 1,
          giseKuru: 1,
          tutarTl: Number((dto as any).meblag),
          aciklama: dto.aciklama,
        }];
      }
      const validLines = satirlarToSave.filter((s) => s.paraId > 0 && Number(s.meblag) > 0);
      for (let i = 0; i < validLines.length; i++) {
        const line = validLines[i];
        const lineReq = new sql.Request(transaction);
        const meblag = Number(line.meblag) || 0;
        const kur = Number(line.kur) || 1;
        const giseKuru = Number(line.giseKuru) || kur;
        const tutarTl = line.tutarTl !== undefined && Number(line.tutarTl) > 0 
          ? Number(line.tutarTl) 
          : parseFloat((meblag * kur).toFixed(2));

        let effectiveParaId = Number(line.paraId) || 1;
        const checkPara = await new sql.Request(transaction)
          .input("CHK_PID", sql.Int, effectiveParaId)
          .query(`SELECT TOP 1 PARA_ID FROM TODVZ_PARA WHERE PARA_ID = @CHK_PID`);
        if (!checkPara.recordset?.[0]) {
          const firstPara = await new sql.Request(transaction).query(`SELECT TOP 1 PARA_ID FROM TODVZ_PARA ORDER BY PARA_ID ASC`);
          if (firstPara.recordset?.[0]?.PARA_ID) {
            effectiveParaId = Number(firstPara.recordset[0].PARA_ID);
          }
        }

        lineReq.input("BANKA_HAREKET_ID", sql.Int, savedId);
        lineReq.input("SATIR_NO", sql.Int, i + 1);
        lineReq.input("PARA_ID", sql.Int, effectiveParaId);
        lineReq.input("MEBLAG", sql.Float, meblag);
        lineReq.input("KUR", sql.Float, kur);
        lineReq.input("GISE_KURU", sql.Float, giseKuru);
        lineReq.input("TUTAR_TL", sql.Float, tutarTl);
        lineReq.input("ACIKLAMA", sql.VarChar(250), line.aciklama ? line.aciklama.trim() : null);

        await lineReq.query(`
          INSERT INTO TODVZ_BANKA_HAREKET_SATIRI (
            BANKA_HAREKET_ID, SATIR_NO, PARA_ID, MEBLAG, KUR, GISE_KURU, TUTAR_TL, ACIKLAMA
          )
          VALUES (
            @BANKA_HAREKET_ID, @SATIR_NO, @PARA_ID, @MEBLAG, @KUR, @GISE_KURU, @TUTAR_TL, @ACIKLAMA
          );
        `);
      }

      await transaction.commit();

      const saved = await this.getHareketById(savedId, dbContext);
      if (!saved) throw ApiError.internal("Banka hareketi kaydedildi ancak okunamadı.");
      return saved;
    } catch (err: any) {
      await transaction.rollback();
      logger.error("[BankaSqlRepository.saveHareket] Error:", err);
      throw ApiError.badRequest(err.message || "Banka hareketi kaydedilemedi.");
    }
  }

  public static async deleteHareket(
    bankaHareketId: number,
    kullaniciId?: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<boolean> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureTables(pool);

    const transaction = new sql.Transaction(pool);
    await transaction.begin();

    try {
      const satReq = new sql.Request(transaction);
      satReq.input("ID", sql.Int, bankaHareketId);
      await satReq.query(`DELETE FROM TODVZ_BANKA_HAREKET_SATIRI WHERE BANKA_HAREKET_ID = @ID`);

      const headReq = new sql.Request(transaction);
      headReq.input("ID", sql.Int, bankaHareketId);
      await headReq.query(`DELETE FROM TODVZ_BANKA_HAREKET WHERE BANKA_HAREKET_ID = @ID`);

      // e-Banka: Vomsis'ten otomatik kesilmiş fiş silinirse hareket "aktarılmayacak" olur, kendiliğinden yeniden fiş kesilmez (docs/EBANKA_VOMSIS_YOL_HARITASI.md, E23)
      const ebankaReq = new sql.Request(transaction);
      ebankaReq.input("ID", sql.Int, bankaHareketId);
      await ebankaReq.query(`
        IF OBJECT_ID('TODVZ_EBANKA_HAREKET', 'U') IS NOT NULL
          UPDATE TODVZ_EBANKA_HAREKET SET AKTARIM_DURUMU = 2, BANKA_HAREKET_ID = NULL WHERE BANKA_HAREKET_ID = @ID;
        -- POS satırlarından elle kesilmiş fiş silinirse satırlar yeniden fişlenebilir olur (E21)
        IF OBJECT_ID('TODVZ_EBANKA_POS_HAREKET', 'U') IS NOT NULL
          UPDATE TODVZ_EBANKA_POS_HAREKET SET BANKA_HAREKET_ID = NULL WHERE BANKA_HAREKET_ID = @ID;
      `);

      await transaction.commit();
      return true;
    } catch (err: any) {
      await transaction.rollback();
      throw ApiError.badRequest(err.message || "Banka hareketi silinemedi.");
    }
  }

  public static async toggleIptalHareket(
    bankaHareketId: number,
    iptal: boolean,
    kullaniciId?: number,
    dbContext?: { dbServer?: string; dbName?: string }
  ): Promise<boolean> {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureTables(pool);

    const req = pool.request();
    req.input("ID", sql.Int, bankaHareketId);
    req.input("IPTAL", sql.Bit, iptal ? 1 : 0);
    req.input("KULLANICI_ID", sql.Int, kullaniciId || 1);

    await req.query(`
      UPDATE TODVZ_BANKA_HAREKET
      SET 
        IPTAL = @IPTAL,
        IPTAL_TARIHI = CASE WHEN @IPTAL = 1 THEN GETDATE() ELSE NULL END,
        GUNCELLEYEN_ID = @KULLANICI_ID,
        GUNCELLEME_ZAMANI = GETDATE()
      WHERE BANKA_HAREKET_ID = @ID;

      -- e-Banka: Vomsis'ten kesilmiş fiş iptal edilince hareket "aktarılmayacak" olur; iptal geri alınırsa yeniden "aktarıldı" (E23)
      IF OBJECT_ID('TODVZ_EBANKA_HAREKET', 'U') IS NOT NULL
        UPDATE TODVZ_EBANKA_HAREKET SET AKTARIM_DURUMU = CASE WHEN @IPTAL = 1 THEN 2 ELSE 1 END WHERE BANKA_HAREKET_ID = @ID;
    `);

    return true;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // LOOKUPS (Banka Adı Dürbün, Muhasebe Kodları, Paralar, Cariler, Vezneler)
  // ═══════════════════════════════════════════════════════════════════════════

  public static async getLookups(dbContext?: { dbServer?: string; dbName?: string }) {
    const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
    await this.ensureTables(pool);

    // 1. Banka Adları (TODVZ_CARI_KART içerisindeki banka hesapları ve kartları)
    let bankaAdlari: any[] = [];
    try {
      const cariBankaRes = await pool.request().query(`
        SELECT 
          CARI_KART_ID as id,
          KOD as kod,
          AD as ad,
          AD as unvan,
          AD as bankaAdi,
          ISNULL(TELEFON, '') as telefon,
          ISNULL(VERGI_KIMLIK_NO, '') as vergiNo,
          ISNULL(ADRES, '') as adres
        FROM [dbo].[TODVZ_CARI_KART]
        WHERE KOD LIKE '102%' 
           OR AD LIKE '%BANK%' 
           OR FILTRE LIKE '%Banka%' 
           OR AD LIKE '%KATILIM%' 
           OR AD LIKE '%GARANT%' 
           OR AD LIKE '%AKBANK%' 
           OR AD LIKE '%İŞ BANK%' 
           OR AD LIKE '%VAKIF%' 
           OR AD LIKE '%ZİRAAT%' 
           OR AD LIKE '%YAPI KREDİ%' 
           OR AD LIKE '%HALK%' 
           OR AD LIKE '%QNB%' 
           OR AD LIKE '%DENİZ%' 
           OR AD LIKE '%TEB%'
        ORDER BY KOD ASC, AD ASC
      `);
      bankaAdlari = cariBankaRes.recordset || [];
    } catch (err: any) {
      logger.warn(`[BankaSqlRepository.getLookups] CARI_KART banka sorgusu: ${err.message}`);
      bankaAdlari = [];
    }

    // Yalnızca veritabanındaki gerçek kayıtlar döner (sabit örnek bankalar eklenmez)

    // 2. Paralar (TODVZ_PARA)
    let paralar: any[] = [];
    try {
      const pRes = await pool.request().query(`
        SELECT PARA_ID as id, KOD as kod, AD as ad, DOVIZ_ALIS_HUCRE_ORANI as alisKuru, DOVIZ_SATIS_HUCRE_ORANI as satisKuru
        FROM TODVZ_PARA
        ORDER BY PARA_ID ASC
      `);
      paralar = pRes.recordset || [];
    } catch {
      paralar = [
        { id: 1, kod: "TL", ad: "Türk Lirası", alisKuru: 1, satisKuru: 1 },
        { id: 2, kod: "USD", ad: "Amerikan Doları", alisKuru: 34.5, satisKuru: 34.6 },
        { id: 3, kod: "EUR", ad: "Euro", alisKuru: 37.8, satisKuru: 37.9 },
        { id: 4, kod: "HAS", ad: "Has Altın", alisKuru: 3000, satisKuru: 3020 },
      ];
    }

    // 3. Vezneler (TODVZ_VEZNE)
    let vezneler: any[] = [];
    try {
      const vRes = await pool.request().query(`
        SELECT VEZNE_ID as id, KOD as kod, AD as ad
        FROM TODVZ_VEZNE
        ORDER BY KOD ASC
      `);
      vezneler = vRes.recordset || [];
    } catch {
      vezneler = [];
    }

    // 4. Cariler (TODVZ_CARI_KART)
    let cariler: any[] = [];
    try {
      const cRes = await pool.request().query(`
        SELECT TOP 300 CARI_KART_ID as id, KOD as kod, AD as unvan, TELEFON as telefon, VERGI_KIMLIK_NO as vergiNo
        FROM TODVZ_CARI_KART
        ORDER BY KOD ASC
      `);
      cariler = cRes.recordset || [];
    } catch {
      cariler = [];
    }

    // 5. Muhasebe Kodları (TODVZ_MUH_HESAP)
    let muhHesaplar: any[] = [];
    try {
      const mRes = await pool.request().query(`
        SELECT MUH_HESAP_KODU as kod, ACIKLAMA as ad
        FROM TODVZ_MUH_HESAP
        WHERE MUH_HESAP_KODU LIKE '102%' OR MUH_HESAP_KODU LIKE '100%' OR MUH_HESAP_KODU LIKE '108%'
        ORDER BY MUH_HESAP_KODU ASC
      `);
      muhHesaplar = mRes.recordset || [];
    } catch {
      muhHesaplar = [
        { kod: "102.01.001", ad: "Garanti BBVA Ticari TL" },
        { kod: "102.01.002", ad: "Akbank Ticari TL" },
        { kod: "102.01.003", ad: "İş Bankası Ticari TL" },
        { kod: "102.02.001", ad: "Garanti BBVA Döviz USD" },
        { kod: "102.02.002", ad: "Akbank Döviz EUR" },
        { kod: "108.01.001", ad: "Diğer Hazır Değerler - POS" },
      ];
    }

    return {
      bankaAdlari,
      paralar,
      vezneler,
      cariler,
      muhHesaplar,
    };
  }
}

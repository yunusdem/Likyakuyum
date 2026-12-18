import sql from "mssql";
import { EVRAK_TURU_DOVIZ, gibeGonderildiMi } from "./ebelgeGonderimKilidi.js";
import crypto from "crypto";
import { getDbPool, getStoredDbCredentials, setDbCredentials } from "../config/mssql.config.js";
import { adminYapilandirildiMi, getAdminPool } from "../config/adminDb.config.js";
import { sifreCoz } from "../utils/kripto.utils.js";
import { logger } from "../utils/logger.js";
import { ApiError } from "../utils/ApiError.js";
import { durbunFiltresiVar, durbunParametreleriniBagla, fisDurbunKosullari } from "../utils/fisDurbunFiltre.js";
import { fisKmvKodu, gecerliKmvSekli } from "../utils/kmv.utils.js";
/** Döviz fişi dürbünü: ürün = para birimi (fiş satırı), tip Alış / Satış / Arbitraj */
export const DOVIZ_DURBUN_KOLONLARI = {
    tarih: "F.TARIH",
    vezne: ["F.VEZNE_ID"],
    urunExists: "((F.IS_ARBITRAJ_LEG = 0 AND EXISTS (SELECT 1 FROM [dbo].[TODVZ_FIS_SATIRI] DS WHERE DS.FIS_ID = F.FIS_ID AND DS.PARA_ID = @DRB_URUN)) OR (F.IS_ARBITRAJ_LEG = 1 AND F.PARA_ID_ARBITRAJ = @DRB_URUN))",
    tipKosullari: {
        "0": "F.TIP = 0",
        "1": "F.TIP = 1",
        arb: "(F.IS_ARBITRAJ = 1 OR F.GELIS_NEDENI LIKE '%Arbitraj%' OR ISNULL(F.ARBITRAJ_ID, 0) > 0)",
    },
    cari: [
        "F.UNVAN",
        "F.VERGI_KIMLIK_NO",
        "F.PASAPORT_NO",
        "(SELECT TOP 1 DC.KOD FROM [dbo].[TODVZ_CARI_KART] DC WHERE DC.CARI_KART_ID = F.CARI_KART_ID)",
    ],
    tutar: "F.TOPLAM_TUTAR",
    belgeNo: ["F.SERI_NO", "F.BELGE_NO", "RTRIM(ISNULL(F.SERI_NO, '')) + RTRIM(ISNULL(F.BELGE_NO, ''))"],
};
export class DovizFisSqlRepository {
    static ensuredPools = new WeakMap();
    static async ensureTablesAndProceduresExist(pool) {
        let pending = DovizFisSqlRepository.ensuredPools.get(pool);
        if (!pending) {
            pending = DovizFisSqlRepository.ensureTablesAndProceduresExistOnce(pool).catch((err) => {
                DovizFisSqlRepository.ensuredPools.delete(pool);
                throw err;
            });
            DovizFisSqlRepository.ensuredPools.set(pool, pending);
        }
        return pending;
    }
    static async ensureTablesAndProceduresExistOnce(pool) {
        try {
            // 1. Table: TODVZ_FIS
            await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'TODVZ_FIS')
        BEGIN
          CREATE TABLE [dbo].[TODVZ_FIS](
            [FIS_ID] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
            [VEZNE_ID] INT NOT NULL,
            [TIP] TINYINT NOT NULL DEFAULT(0),
            [TARIH] DATETIME NOT NULL,
            [ZAMAN] DATETIME NOT NULL DEFAULT(GETDATE()),
            [SERI_NO] VARCHAR(20) NULL,
            [BELGE_NO] VARCHAR(50) NULL,
            [GELIS_NEDENI] VARCHAR(100) NULL,
            [KUR_TURU] TINYINT NOT NULL DEFAULT(0),
            [ISTATISTIK_ID] INT NULL,
            [CARI_KART_ID] INT NULL,
            [KAYITSIZ_MUSTERI_ID] INT NULL,
            [UNVAN] VARCHAR(100) NULL,
            [KISILIK_TIPI] TINYINT NOT NULL DEFAULT(0),
            [UYRUK_ID] INT NULL,
            [ULKE_ID] INT NULL,
            [PASAPORT_NO] VARCHAR(30) NULL,
            [HUKUKI_YAPI_ID] INT NULL,
            [VERGI_DAIRESI_ID] INT NULL,
            [VERGI_KIMLIK_NO] VARCHAR(20) NULL,
            [BABA_ADI] VARCHAR(50) NULL,
            [ADRES] VARCHAR(250) NULL,
            [ILCE_ID] INT NULL,
            [POSTA_KODU_ID] INT NULL,
            [IL_ID] INT NULL,
            [VEKIL_TURU] TINYINT NULL,
            [VEKIL_KISILIK_TIPI] TINYINT NULL,
            [VEKIL_ADI] VARCHAR(50) NULL,
            [VEKIL_KIMLIK_NO] VARCHAR(20) NULL,
            [TOPLAM_TUTAR] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [YUVARLAMA] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [ODEME_TUTARI] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [BANKA_HESABI_ID] INT NULL,
            [KMV_UYGULAMA_SEKLI] TINYINT NULL,
            [EPOSTA] VARCHAR(100) NULL,
            [MERKEZ_USD_KURU] DECIMAL(18,6) NULL,
            [GISE_USD_KURU] DECIMAL(18,6) NULL,
            [GM_BEYANNAME_TARIH] DATETIME NULL,
            [GM_BEYANNAME_NO] VARCHAR(30) NULL,
            [GM_DOVIZ_TARIH] DATETIME NULL,
            [GM_DOVIZ_SAYI] VARCHAR(30) NULL,
            [GM_TEYIT_TARIH] DATETIME NULL,
            [GM_TEYIT_SAYI] VARCHAR(30) NULL,
            [GM_FATURA_NO] VARCHAR(30) NULL,
            [ARBITRAJ_ID] INT NULL,
            [TELEFON_NO] VARCHAR(30) NULL,
            [MESLEK_ID] INT NULL,
            [DOGUM_TARIHI] DATETIME NULL,
            [DOGUM_YERI] VARCHAR(100) NULL,
            [KIMLIK_SERI_NO] VARCHAR(30) NULL,
            [ANNE_ADI] VARCHAR(50) NULL,
            [IPTAL] BIT NOT NULL DEFAULT(0),
            [IPTAL_TARIHI] DATETIME NULL,
            [MASAK_LISTESINDE_VAR] BIT NOT NULL DEFAULT(0),
            [SUPHELI_ISLEMLER_YETKILI_ID] INT NULL,
            [YUVARLAMA_ARALIGI] DECIMAL(18,4) NULL,
            [YUVARLAMA_ESIGI] DECIMAL(18,4) NULL,
            [E_FATURA_POSTA_KUTUSU] VARCHAR(100) NULL,
            [BELGE_TURU] TINYINT NULL,
            [E_FATURA_ETTN] UNIQUEIDENTIFIER NULL,
            [KIMLIK_GECERLILIK_TARIHI] DATETIME NULL,
            [KIMLIK_BELGE_TURU] TINYINT NULL,
            [EKLEYEN_ID] INT NOT NULL DEFAULT(1),
            [EKLEME_ZAMANI] DATETIME NOT NULL DEFAULT(GETDATE()),
            [GUNCELLEYEN_ID] INT NOT NULL DEFAULT(1),
            [GUNCELLEME_ZAMANI] DATETIME NOT NULL DEFAULT(GETDATE()),
            [GUID] UNIQUEIDENTIFIER NULL
          )
        END

        IF EXISTS (SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'TODVZ_FIS')
        BEGIN
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'SIRKET_TURU')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [SIRKET_TURU] TINYINT NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'DERNEK_AMACI')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [DERNEK_AMACI] VARCHAR(100) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'YETKILI_KISI_ID')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [YETKILI_KISI_ID] INT NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'YETKILI_KISI')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [YETKILI_KISI] VARCHAR(100) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'KIMLIK_KAYNAGI')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [KIMLIK_KAYNAGI] VARCHAR(100) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'POSTA_KODU')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [POSTA_KODU] VARCHAR(20) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'ILCE')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [ILCE] VARCHAR(100) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'IL')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [IL] VARCHAR(100) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'IS_ARBITRAJ')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [IS_ARBITRAJ] BIT NOT NULL CONSTRAINT DF_TODVZ_FIS_IS_ARBITRAJ DEFAULT(0);
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'ARBITRAJ_ID')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [ARBITRAJ_ID] INT NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'BANKA_ACIKLAMA')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [BANKA_ACIKLAMA] VARCHAR(250) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'CINSIYET')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [CINSIYET] VARCHAR(20) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'MESLEK_UNVANI')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [MESLEK_UNVANI] VARCHAR(100) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'CALISTIGI_KURUM')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [CALISTIGI_KURUM] VARCHAR(150) NULL;
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'ALINAN_PARA')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [ALINAN_PARA] DECIMAL(18,4) NOT NULL CONSTRAINT DF_TODVZ_FIS_ALINAN_PARA DEFAULT(0);
          IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'TODVZ_FIS' AND COLUMN_NAME = 'PARA_USTU')
            ALTER TABLE [dbo].[TODVZ_FIS] ADD [PARA_USTU] DECIMAL(18,4) NOT NULL CONSTRAINT DF_TODVZ_FIS_PARA_USTU DEFAULT(0);
        END
      `);
            await pool.request().query(`
        CREATE OR ALTER PROCEDURE [dbo].[SODVZ_FIS_PARA_USTU_KAYDET]
          @FIS_ID INT,
          @ALINAN_PARA DECIMAL(18,4) = 0,
          @PARA_USTU DECIMAL(18,4) = 0
        AS
        BEGIN
          SET NOCOUNT ON;
          IF @FIS_ID IS NULL OR @FIS_ID <= 0 RETURN;
          UPDATE [dbo].[TODVZ_FIS]
          SET [ALINAN_PARA] = ISNULL(@ALINAN_PARA, 0),
              [PARA_USTU]   = ISNULL(@PARA_USTU, 0)
          WHERE [FIS_ID] = @FIS_ID;
        END
      `);
            // 2. Table: TODVZ_FIS_SATIRI
            await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'TODVZ_FIS_SATIRI')
        BEGIN
          CREATE TABLE [dbo].[TODVZ_FIS_SATIRI](
            [FIS_SATIRI_ID] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
            [FIS_ID] INT NOT NULL,
            [SATIR_NO] INT NOT NULL,
            [MIKTAR] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [PARA_ID] INT NOT NULL,
            [KUR] DECIMAL(18,6) NOT NULL DEFAULT(1),
            [ISCILIK] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [GISE_KURU] DECIMAL(18,6) NOT NULL DEFAULT(1),
            [TUTAR] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [KOMISYON_ORANI] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [KOMISYON] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [BMV_ORANI] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [BMV] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [KMV_ORANI] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [KMV] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [KDV_ORANI] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [KDV] DECIMAL(18,4) NOT NULL DEFAULT(0),
            [BANKA_HESABI_ID] INT NULL,
            [SERI_NO] VARCHAR(20) NULL,
            [BELGE_NO] VARCHAR(50) NULL,
            [ETTN] UNIQUEIDENTIFIER NULL,
            [E_BELGE_DURUMU] TINYINT NULL DEFAULT(0),
            [E_BELGE_HATA_ACIKLAMASI] VARCHAR(250) NULL
          )
        END
      `);
            // 2.1 Table: TODVZ_FIS_ARBITRAJ (Müstakil Arbitraj Tablosu)
            await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'TODVZ_FIS_ARBITRAJ')
        BEGIN
          CREATE TABLE [dbo].[TODVZ_FIS_ARBITRAJ] (
            [ARBITRAJ_ID] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
            [FIS_ID] INT NOT NULL,
            [SATIR_NO] INT NOT NULL DEFAULT 1,
            [ISLEM_YONU] VARCHAR(10) NOT NULL DEFAULT 'satis',
            [PARA_ID] INT NOT NULL DEFAULT 1,
            [PARA_KODU] VARCHAR(20) NULL,
            [PARA_ADI] VARCHAR(100) NULL,
            [MIKTAR] DECIMAL(18,4) NOT NULL DEFAULT 0,
            [KUR] DECIMAL(18,6) NOT NULL DEFAULT 0,
            [TUTAR] DECIMAL(18,2) NOT NULL DEFAULT 0,
            [KOMISYON_ORANI] DECIMAL(9,4) NOT NULL DEFAULT 0,
            [KOMISYON] DECIMAL(18,2) NOT NULL DEFAULT 0,
            [BMV_ORANI] DECIMAL(9,4) NOT NULL DEFAULT 0,
            [BMV] DECIMAL(18,2) NOT NULL DEFAULT 0,
            [KMV_ORANI] DECIMAL(9,4) NOT NULL DEFAULT 0,
            [KMV] DECIMAL(18,2) NOT NULL DEFAULT 0,
            [IS_MADEN] BIT NOT NULL DEFAULT 0,
            [MILYEM] INT NOT NULL DEFAULT 1000,
            [SERI_NO] VARCHAR(30) NULL,
            [BELGE_NO] VARCHAR(50) NULL,
            [ETTN] VARCHAR(50) NULL,
            [GIRIS_KOD] VARCHAR(20) NULL,
            [GIRIS_MIKTAR] DECIMAL(18,4) NULL,
            [CIKIS_KOD] VARCHAR(20) NULL,
            [CIKIS_MIKTAR] DECIMAL(18,4) NULL,
            [PARITE] DECIMAL(18,6) NULL,
            [HEDEF_TL_TUTAR] DECIMAL(18,2) NULL,
            [CARI_ID] INT NULL,
            [CARI_KODU] VARCHAR(50) NULL,
            [CARI_UNVAN] VARCHAR(250) NULL,
            [VKN_TCKN] VARCHAR(50) NULL,
            [ISTATISTIK_KODU] VARCHAR(50) NULL,
            [DETAY_JSON] NVARCHAR(MAX) NULL,
            [EKLEME_ZAMANI] DATETIME NOT NULL DEFAULT GETDATE(),
            [GUNCELLEME_ZAMANI] DATETIME NOT NULL DEFAULT GETDATE()
          );
        END

        IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TODVZ_FIS_ARBITRAJ_FIS_ID' AND object_id = OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ'))
        BEGIN
          CREATE NONCLUSTERED INDEX [IX_TODVZ_FIS_ARBITRAJ_FIS_ID]
          ON [dbo].[TODVZ_FIS_ARBITRAJ] ([FIS_ID]);
        END
      `);
            // 3. Table: TODVZ_NUMERATOR
            await pool.request().query(`
        IF NOT EXISTS (SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'TODVZ_NUMERATOR')
        BEGIN
          CREATE TABLE [dbo].[TODVZ_NUMERATOR](
            [YAZICI_ID] INT NULL,
            [TUR] TINYINT NOT NULL,
            [ONEK] VARCHAR(50) NULL,
            [BASLANGIC] INT NOT NULL DEFAULT(1),
            [BITIS] INT NOT NULL DEFAULT(0),
            [UZUNLUK] INT NOT NULL DEFAULT(10),
            [ONUNE_SIFIR_KOY] BIT NOT NULL DEFAULT(1)
          );
        END

        IF OBJECT_ID('dbo.TODVZ_EBELGE_KAYNAK', 'U') IS NULL
        BEGIN
          CREATE TABLE [dbo].[TODVZ_EBELGE_KAYNAK] (
            [ANAHTAR] VARCHAR(80) NOT NULL PRIMARY KEY,
            [BELGE_NO] VARCHAR(40) NOT NULL,
            [DURUM] VARCHAR(30) NOT NULL,
            [HATA] NVARCHAR(2000) NULL,
            [TARIH] DATETIME2 NOT NULL DEFAULT SYSDATETIME()
          );
        END

        IF OBJECT_ID('dbo.TODVZ_EBELGE_GIDEN', 'U') IS NULL
        BEGIN
          CREATE TABLE [dbo].[TODVZ_EBELGE_GIDEN] (
            [UUID] VARCHAR(60) NOT NULL PRIMARY KEY,
            [BELGE_NO] VARCHAR(40) NOT NULL,
            [BELGE_TURU] VARCHAR(20) NOT NULL DEFAULT 'EFatura',
            [PROFIL] VARCHAR(40) NULL,
            [FATURA_TIPI] VARCHAR(30) NULL,
            [TASLAK_MI] BIT NOT NULL DEFAULT 1,
            [ALICI_VKN] VARCHAR(11) NULL,
            [ALICI_ALIAS] NVARCHAR(150) NULL,
            [ALICI_UNVAN] NVARCHAR(300) NULL,
            [DUZENLEME_TARIHI] DATETIME NULL,
            [TUTAR] FLOAT NULL,
            [PARA_BIRIMI] VARCHAR(10) NULL,
            [GONDERIM_DURUMU] VARCHAR(20) NOT NULL DEFAULT 'HAZIRLANDI',
            [SEMA_GECERLI] BIT NULL,
            [SCHEMATRON_GECERLI] BIT NULL,
            [ICE_RESPONSE_CODE] VARCHAR(20) NULL,
            [ICE_RESPONSE_MESAJ] NVARCHAR(1000) NULL,
            [GIB_STATU_KODU] INT NULL,
            [GIB_STATU_ACIKLAMA] NVARCHAR(500) NULL,
            [KAYNAK_FIS_ID] VARCHAR(60) NULL,
            [XML_ICERIK] NVARCHAR(MAX) NULL,
            [OLUSTURAN] NVARCHAR(50) NULL,
            [OLUSTURMA_TARIHI] DATETIME NOT NULL DEFAULT GETDATE(),
            [GONDEREN] NVARCHAR(50) NULL,
            [GONDERIM_TARIHI] DATETIME NULL,
            [IPTAL_TARIHI] DATETIME NULL,
            [IPTAL_EDEN] NVARCHAR(50) NULL
          );
        END
      `);
            // 4. Stored Procedure: SODVZ_NUMERATOR_URET
            try {
                await pool.request().query(`
          CREATE OR ALTER PROCEDURE [dbo].[SODVZ_NUMERATOR_URET]
            @NUMERATOR_TURU INT,
            @NUMARA VARCHAR(50) OUTPUT,
            @YAZICI_ID INT = NULL,
            @SAYFA_SAYISI INT = 1,
            @ONEK VARCHAR(50) = NULL OUTPUT,
            @ONUNE_SIFIR_KOY BIT = 1 OUTPUT
          AS
          BEGIN
            SET NOCOUNT ON;
            DECLARE @BASLANGIC BIGINT = 1;
            DECLARE @BITIS BIGINT = 0;
            DECLARE @UZUNLUK INT = 10;
            DECLARE @FOUND_TUR INT = NULL;
            DECLARE @FOUND_YAZICI INT = NULL;

            -- 1. Hedef numaratörü bul
            SELECT TOP 1 
              @FOUND_TUR = TUR,
              @FOUND_YAZICI = YAZICI_ID,
              @ONEK = LTRIM(RTRIM(ISNULL(ONEK, ''))),
              @BASLANGIC = ISNULL(BASLANGIC, 1),
              @BITIS = ISNULL(BITIS, 0),
              @UZUNLUK = CASE WHEN ISNULL(UZUNLUK, 0) > 0 THEN UZUNLUK WHEN @NUMERATOR_TURU BETWEEN 14 AND 21 THEN 16 ELSE 10 END,
              @ONUNE_SIFIR_KOY = ISNULL(ONUNE_SIFIR_KOY, 1)
            FROM [dbo].[TODVZ_NUMERATOR]
            WHERE TUR = @NUMERATOR_TURU
              AND (@YAZICI_ID IS NULL OR YAZICI_ID = @YAZICI_ID OR YAZICI_ID IS NULL OR YAZICI_ID = 0)
            ORDER BY CASE WHEN YAZICI_ID = @YAZICI_ID THEN 0 WHEN YAZICI_ID IS NOT NULL THEN 1 ELSE 2 END, YAZICI_ID DESC;

            -- 2. Hedef tür tanımlı değilse aynı yönün #1 numaratörüne düş (Seri: 0/4, e-Belge: 14/18), sonra standart 8/9
            IF @FOUND_TUR IS NULL AND @NUMERATOR_TURU IN (1, 2, 3, 5, 6, 7)
            BEGIN
              DECLARE @SERI_BASE_TUR INT = CASE WHEN @NUMERATOR_TURU <= 3 THEN 0 ELSE 4 END;
              SELECT TOP 1 
                @FOUND_TUR = TUR,
                @FOUND_YAZICI = YAZICI_ID,
                @ONEK = LTRIM(RTRIM(ISNULL(ONEK, ''))),
                @BASLANGIC = ISNULL(BASLANGIC, 1),
                @BITIS = ISNULL(BITIS, 0),
                @UZUNLUK = CASE WHEN ISNULL(UZUNLUK, 0) > 0 THEN UZUNLUK ELSE 10 END,
                @ONUNE_SIFIR_KOY = ISNULL(ONUNE_SIFIR_KOY, 1)
              FROM [dbo].[TODVZ_NUMERATOR]
              WHERE TUR = @SERI_BASE_TUR
              ORDER BY CASE WHEN YAZICI_ID = @YAZICI_ID THEN 0 WHEN YAZICI_ID IS NOT NULL THEN 1 ELSE 2 END, YAZICI_ID DESC;
            END;

            IF @FOUND_TUR IS NULL AND @NUMERATOR_TURU >= 14 AND @NUMERATOR_TURU <= 21
            BEGIN
              DECLARE @EBELGE_BASE_TUR INT = CASE WHEN @NUMERATOR_TURU <= 17 THEN 14 ELSE 18 END;
              SELECT TOP 1 
                @FOUND_TUR = TUR,
                @FOUND_YAZICI = YAZICI_ID,
                @ONEK = LTRIM(RTRIM(ISNULL(ONEK, ''))),
                @BASLANGIC = ISNULL(BASLANGIC, 1),
                @BITIS = ISNULL(BITIS, 0),
                @UZUNLUK = CASE WHEN ISNULL(UZUNLUK, 0) > 0 THEN UZUNLUK ELSE 16 END,
                @ONUNE_SIFIR_KOY = ISNULL(ONUNE_SIFIR_KOY, 1)
              FROM [dbo].[TODVZ_NUMERATOR]
              WHERE TUR = @EBELGE_BASE_TUR
              ORDER BY CASE WHEN YAZICI_ID = @YAZICI_ID THEN 0 WHEN YAZICI_ID IS NOT NULL THEN 1 ELSE 2 END, YAZICI_ID DESC;

              IF @FOUND_TUR IS NULL
              BEGIN
                DECLARE @FALLBACK_TUR INT = CASE WHEN @NUMERATOR_TURU <= 17 THEN 8 ELSE 9 END;
                SELECT TOP 1 
                  @FOUND_TUR = TUR,
                  @FOUND_YAZICI = YAZICI_ID,
                  @ONEK = LTRIM(RTRIM(ISNULL(ONEK, ''))),
                  @BASLANGIC = ISNULL(BASLANGIC, 1),
                  @BITIS = ISNULL(BITIS, 0),
                  @UZUNLUK = CASE WHEN ISNULL(UZUNLUK, 0) > 0 THEN UZUNLUK ELSE 16 END,
                  @ONUNE_SIFIR_KOY = ISNULL(ONUNE_SIFIR_KOY, 1)
                FROM [dbo].[TODVZ_NUMERATOR]
                WHERE TUR = @FALLBACK_TUR
                ORDER BY CASE WHEN YAZICI_ID = @YAZICI_ID THEN 0 WHEN YAZICI_ID IS NOT NULL THEN 1 ELSE 2 END, YAZICI_ID DESC;
              END;
            END;

            IF @FOUND_TUR IS NULL AND @NUMERATOR_TURU IN (8, 9)
            BEGIN
              DECLARE @STD_TO_EBELGE INT = CASE WHEN @NUMERATOR_TURU = 8 THEN 14 ELSE 18 END;
              SELECT TOP 1 
                @FOUND_TUR = TUR,
                @FOUND_YAZICI = YAZICI_ID,
                @ONEK = LTRIM(RTRIM(ISNULL(ONEK, ''))),
                @BASLANGIC = ISNULL(BASLANGIC, 1),
                @BITIS = ISNULL(BITIS, 0),
                @UZUNLUK = CASE WHEN ISNULL(UZUNLUK, 0) > 0 THEN UZUNLUK ELSE 16 END,
                @ONUNE_SIFIR_KOY = ISNULL(ONUNE_SIFIR_KOY, 1)
              FROM [dbo].[TODVZ_NUMERATOR]
              WHERE TUR = @STD_TO_EBELGE
              ORDER BY CASE WHEN YAZICI_ID = @YAZICI_ID THEN 0 WHEN YAZICI_ID IS NOT NULL THEN 1 ELSE 2 END, YAZICI_ID DESC;
            END;

            IF @FOUND_TUR IS NOT NULL
            BEGIN
              DECLARE @NUM_STR VARCHAR(50) = CAST(@BASLANGIC AS VARCHAR(50));
              DECLARE @REQ_PAD INT = @UZUNLUK - LEN(ISNULL(@ONEK, ''));
              IF @REQ_PAD < 1 SET @REQ_PAD = 1;

              IF @ONUNE_SIFIR_KOY = 1
              BEGIN
                IF LEN(@NUM_STR) < @REQ_PAD
                  SET @NUM_STR = REPLICATE('0', @REQ_PAD - LEN(@NUM_STR)) + @NUM_STR;
              END;

              SET @NUMARA = ISNULL(@ONEK, '') + @NUM_STR;

              -- Sayacı artır ve güncelle
              UPDATE [dbo].[TODVZ_NUMERATOR]
              SET BASLANGIC = @BASLANGIC + ISNULL(@SAYFA_SAYISI, 1)
              WHERE TUR = @FOUND_TUR
                AND (
                  (@FOUND_YAZICI IS NULL AND (YAZICI_ID IS NULL OR YAZICI_ID = 0))
                  OR (YAZICI_ID = @FOUND_YAZICI)
                );

              RETURN 0;
            END
            ELSE
            BEGIN
              -- Numaratör kaydı hiç yoksa varsayılan üretim
              SET @ONEK = CASE 
                WHEN @NUMERATOR_TURU IN (0, 1, 2, 3) THEN 'A'
                WHEN @NUMERATOR_TURU IN (4, 5, 6, 7) THEN 'S'
                WHEN @NUMERATOR_TURU = 8 THEN 'DAB'
                WHEN @NUMERATOR_TURU = 9 THEN 'DSB'
                WHEN @NUMERATOR_TURU >= 14 AND @NUMERATOR_TURU <= 17 THEN 'EDA'
                WHEN @NUMERATOR_TURU >= 18 AND @NUMERATOR_TURU <= 21 THEN 'EDS'
                WHEN @NUMERATOR_TURU = 10 THEN 'TR'
                ELSE 'DOC'
              END;
              SET @ONUNE_SIFIR_KOY = 1;
              SET @UZUNLUK = 10;
              
              DECLARE @LAST_VAL BIGINT = ISNULL((SELECT MAX(FIS_ID) FROM TODVZ_FIS), 0) + 1;
              DECLARE @PAD_LEN INT = CASE WHEN @NUMERATOR_TURU >= 14 AND @NUMERATOR_TURU <= 21 THEN 13 ELSE 7 END;
              SET @NUMARA = @ONEK + RIGHT(REPLICATE('0', @PAD_LEN) + CAST(@LAST_VAL AS VARCHAR(20)), @PAD_LEN);
              RETURN 0;
            END;
          END;
        `);
            }
            catch (eProc) {
                // Procedure definition might exist in base database
            }
            // 5. Stored Procedure: SODVZ_FIS_KAYDET (Otomatik Seri No & Belge No desteğiyle)
            try {
                await pool.request().query(`
          CREATE OR ALTER PROCEDURE [dbo].[SODVZ_FIS_KAYDET]
            @FIS_ID INT OUTPUT,
            @VEZNE_ID INT,
            @TIP TINYINT,
            @TARIH DATETIME,
            @ZAMAN DATETIME,
            @SERI_NO VARCHAR(20) OUTPUT,
            @BELGE_NO VARCHAR(50) OUTPUT,
            @GELIS_NEDENI VARCHAR(100) = NULL,
            @KUR_TURU TINYINT = 0,
            @ISTATISTIK_ID INT = NULL,
            @CARI_KART_ID INT = NULL,
            @UNVAN VARCHAR(100) = NULL,
            @KISILIK_TIPI TINYINT = 0,
            @UYRUK_ID INT = NULL,
            @ULKE_ID INT = NULL,
            @PASAPORT_NO VARCHAR(30) = NULL,
            @HUKUKI_YAPI_ID INT = NULL,
            @VERGI_DAIRESI_ID INT = NULL,
            @VERGI_KIMLIK_NO VARCHAR(20) = NULL,
            @BABA_ADI VARCHAR(50) = NULL,
            @ADRES VARCHAR(250) = NULL,
            @ILCE_ID INT = NULL,
            @POSTA_KODU_ID INT = NULL,
            @IL_ID INT = NULL,
            @VEKIL_TURU TINYINT = 0,
            @VEKIL_KISILIK_TIPI TINYINT = 0,
            @VEKIL_ADI VARCHAR(50) = NULL,
            @VEKIL_KIMLIK_NO VARCHAR(20) = NULL,
            @TOPLAM_TUTAR DECIMAL(18,4) = 0,
            @YUVARLAMA DECIMAL(18,4) = 0,
            @ODEME_TUTARI DECIMAL(18,4) = 0,
            @BANKA_HESABI_ID INT = NULL,
            @KMV_UYGULAMA_SEKLI TINYINT = 0,
            @EPOSTA VARCHAR(100) = NULL,
            @MERKEZ_USD_KURU DECIMAL(18,6) = 1,
            @GISE_USD_KURU DECIMAL(18,6) = 1,
            @GM_BEYANNAME_TARIH DATETIME = NULL,
            @GM_BEYANNAME_NO VARCHAR(30) = NULL,
            @GM_DOVIZ_TARIH DATETIME = NULL,
            @GM_DOVIZ_SAYI VARCHAR(30) = NULL,
            @GM_TEYIT_TARIH DATETIME = NULL,
            @GM_TEYIT_SAYI VARCHAR(30) = NULL,
            @GM_FATURA_NO VARCHAR(30) = NULL,
            @ARBITRAJ_ID INT = NULL,
            @IS_ARBITRAJ BIT = 0,
            @TELEFON_NO VARCHAR(30) = NULL,
            @MESLEK_ID INT = NULL,
            @DOGUM_TARIHI DATETIME = NULL,
            @DOGUM_YERI VARCHAR(100) = NULL,
            @KIMLIK_SERI_NO VARCHAR(30) = NULL,
            @ANNE_ADI VARCHAR(50) = NULL,
            @IPTAL BIT = 0,
            @IPTAL_TARIHI DATETIME = NULL,
            @MASAK_LISTESINDE_VAR BIT = 0,
            @SUPHELI_ISLEMLER_YETKILI_ID INT = NULL,
            @YUVARLAMA_ARALIGI DECIMAL(18,4) = 0,
            @YUVARLAMA_ESIGI DECIMAL(18,4) = 0,
            @E_FATURA_POSTA_KUTUSU VARCHAR(100) = NULL,
            @BELGE_TURU TINYINT = 0,
            @KIMLIK_GECERLILIK_TARIHI DATETIME = NULL,
            @KIMLIK_BELGE_TURU TINYINT = 0,
            @KULLANICI_ID INT = 1,
            @YAZICI_ID INT = NULL,
            @GUID UNIQUEIDENTIFIER = NULL,
            @DEGISIKLIK_TAKIP_VAR BIT = 0,
            @YENI_KAYIT BIT OUTPUT
          AS
          BEGIN
            SET NOCOUNT ON;
            DECLARE @HATA_MESAJI VARCHAR(250);
            DECLARE @DONUS_KODU INT;
            DECLARE @SIMDIKI_ZAMAN DATETIME;
            DECLARE @DONEM_ONAY_TARIHI DATETIME;
            DECLARE @E_DOVIZ_FIS_BASLANGIC_TARIHI DATETIME;
            DECLARE @ONCEKI_E_DOVIZ_FIS_BASLANGIC_TARIHI DATETIME;
            DECLARE @KONTROL_EDILECEK_TARIH DATETIME;
            DECLARE @ONCEKI_TARIH DATETIME;
            DECLARE @KAYITSIZ_MUSTERI_ID INT;
            DECLARE @DONUS_DEGERI INT;

            IF @CARI_KART_ID < 0
            BEGIN
              SET @KAYITSIZ_MUSTERI_ID = ABS(@CARI_KART_ID);
              SET @CARI_KART_ID = NULL;
            END
            ELSE IF @CARI_KART_ID = 0 SET @CARI_KART_ID = NULL;

            SET @SIMDIKI_ZAMAN = GETDATE();
            DECLARE @NUMERATOR_TURU TINYINT;
            DECLARE @FIS_DIZAYN_TIPI TINYINT = 0;
            DECLARE @SATIR_SAYISI INT;
            DECLARE @CIKTI_SATIR_SAYISI INT = 1;
            DECLARE @SAYFA_SAYISI INT;
            DECLARE @ONEK VARCHAR(20);
            DECLARE @ONUNE_SIFIR_KOY BIT = 1;
            DECLARE @SATIR_NO INT;
            DECLARE @SAYAC BIGINT;
            DECLARE @NO VARCHAR(50);
            DECLARE @ISTATISTIK_KODU VARCHAR(50);
            DECLARE @ONCEKI_IPTAL BIT;
            DECLARE @GONDERILDI BIT;
            DECLARE @ONCEKI_GONDERILDI BIT;

            IF @GUID IS NOT NULL SELECT @FIS_ID = FIS_ID FROM TODVZ_FIS WHERE GUID = @GUID;
            IF (@FIS_ID IS NULL) SET @YENI_KAYIT = 1;
            ELSE SET @YENI_KAYIT = 0;

            UPDATE #TODVZ_ISKELE_FIS_SATIRI SET ETTN = NEWID() WHERE ETTN IS NULL;
            UPDATE #TODVZ_ISKELE_FIS_SATIRI SET E_BELGE_DURUMU = 0, E_BELGE_HATA_ACIKLAMASI = NULL WHERE E_BELGE_DURUMU = 2;

            IF OBJECT_ID('TODVZ_ISTATISTIK') IS NOT NULL AND @ISTATISTIK_ID IS NOT NULL
            BEGIN
              DECLARE @IST_FIS_TIPI INT;
              SELECT 
                @DONEM_ONAY_TARIHI = T.DONEM_ONAY_TARIHI, 
                @ISTATISTIK_KODU = IST.KOD, 
                @FIS_DIZAYN_TIPI = ISNULL(IST.FIS_DIZAYN_TIPI, 0), 
                @CIKTI_SATIR_SAYISI = ISNULL(IST.CIKTI_SATIR_SAYISI, 1),
                @IST_FIS_TIPI = ISNULL(IST.FIS_TIPI, 0),
                @E_DOVIZ_FIS_BASLANGIC_TARIHI = CASE ISNULL(IST.FIS_DIZAYN_TIPI, 0) + 1
                  WHEN 1 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_1
                  WHEN 2 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_2
                  WHEN 3 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_3
                  WHEN 4 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_4
                END
              FROM TODVZ_TANIM T, TODVZ_ISTATISTIK IST
              WHERE IST.ISTATISTIK_ID = @ISTATISTIK_ID;

              -- Alış fişinde sadece Alış (0) ve Alış-Satış (2)
              IF @TIP = 0 AND @IST_FIS_TIPI NOT IN (0, 2)
              BEGIN
                SET @HATA_MESAJI = 'Alış fişinde sadece Alış (0) veya Alış-Satış (2) istatistik kodları kullanılabilir.';
                GOTO UNDO;
              END;

              -- Satış fişinde sadece Satış (1) ve Alış-Satış (2)
              IF @TIP = 1 AND @IST_FIS_TIPI NOT IN (1, 2)
              BEGIN
                SET @HATA_MESAJI = 'Satış fişinde sadece Satış (1) veya Alış-Satış (2) istatistik kodları kullanılabilir.';
                GOTO UNDO;
              END;
            END;

            IF @E_DOVIZ_FIS_BASLANGIC_TARIHI IS NOT NULL AND @TARIH >= @E_DOVIZ_FIS_BASLANGIC_TARIHI 
              SET @DEGISIKLIK_TAKIP_VAR = 1;
            SET @KONTROL_EDILECEK_TARIH = @TARIH;

            IF @FIS_ID IS NOT NULL
            BEGIN
              SELECT 
                @ONCEKI_IPTAL = IPTAL, 
                @KONTROL_EDILECEK_TARIH = TARIH,
                @ONCEKI_E_DOVIZ_FIS_BASLANGIC_TARIHI = CASE ISNULL(IST.FIS_DIZAYN_TIPI, 0) + 1
                  WHEN 1 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_1
                  WHEN 2 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_2
                  WHEN 3 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_3
                  WHEN 4 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_4
                END
              FROM TODVZ_FIS F
              INNER JOIN TODVZ_ISTATISTIK IST ON IST.ISTATISTIK_ID = F.ISTATISTIK_ID, TODVZ_TANIM T
              WHERE F.FIS_ID = @FIS_ID;
            END;

            IF @DONEM_ONAY_TARIHI IS NOT NULL AND @KONTROL_EDILECEK_TARIH <= @DONEM_ONAY_TARIHI
            BEGIN
              SET @HATA_MESAJI = 'Onaylanmış hesap dönemine ait işlem yapılamaz';
              GOTO UNDO;
            END;

            IF @ISTATISTIK_ID IS NOT NULL /*Ofis.Doviz programı*/
            BEGIN
              SELECT @SATIR_SAYISI = COUNT(*) FROM #TODVZ_ISKELE_FIS_SATIRI;
              IF ISNULL(@SATIR_SAYISI, 0) = 0 SET @SATIR_SAYISI = 1;
              IF ISNULL(@CIKTI_SATIR_SAYISI, 0) = 0 SET @CIKTI_SATIR_SAYISI = 1;
              SET @SAYFA_SAYISI = @SATIR_SAYISI / @CIKTI_SATIR_SAYISI;
              IF @SATIR_SAYISI % @CIKTI_SATIR_SAYISI <> 0 SET @SAYFA_SAYISI = @SAYFA_SAYISI + 1;

              -- SERI NO ÜRETİMİ (G- Numaratörler: Alış #1..#4 -> TUR 0..3, Satış #1..#4 -> TUR 4..7; 10 hane)
              IF (@SERI_NO IS NULL OR LEN(LTRIM(RTRIM(@SERI_NO))) = 0)
              BEGIN
                SET @NUMERATOR_TURU = @TIP * 4 + ISNULL(@FIS_DIZAYN_TIPI, 0);
                DECLARE @NUM_YAZICI_ID_SERI INT = @YAZICI_ID;
                IF @NUM_YAZICI_ID_SERI IS NULL AND OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
                BEGIN
                  SELECT TOP 1 @NUM_YAZICI_ID_SERI = YAZICI_ID
                  FROM TODVZ_NUMERATOR
                  WHERE TUR = @NUMERATOR_TURU AND YAZICI_ID IS NOT NULL
                  ORDER BY YAZICI_ID DESC;
                END;

                IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
                BEGIN
                  BEGIN TRY
                    EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @NUMERATOR_TURU, @SERI_NO OUTPUT, @NUM_YAZICI_ID_SERI, @SAYFA_SAYISI, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
                  END TRY
                  BEGIN CATCH
                  END CATCH;

                  IF (@SERI_NO IS NULL OR LEN(LTRIM(RTRIM(@SERI_NO))) = 0) AND @NUM_YAZICI_ID_SERI IS NOT NULL
                  BEGIN
                    BEGIN TRY
                      EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @NUMERATOR_TURU, @SERI_NO OUTPUT, NULL, @SAYFA_SAYISI, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
                    END TRY
                    BEGIN CATCH
                    END CATCH;
                  END;
                END;

                IF @DONUS_KODU = 1
                BEGIN
                  SET @HATA_MESAJI = 'Numeratör bitiş sayısını geçmiş';
                  GOTO UNDO;
                END;

                -- Önüne 0 konulduysa ilk 0'ı fiş dizayn tipi (0,1,2,3) yap
                IF @ONUNE_SIFIR_KOY = 1 AND @SERI_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@SERI_NO))) > 0
                BEGIN
                  DECLARE @SP_S_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@ONEK, '')));
                  DECLARE @SP_S_TRIM VARCHAR(50) = LTRIM(RTRIM(@SERI_NO));
                  DECLARE @SP_S_NUM VARCHAR(50) = CASE
                    WHEN LEN(@SP_S_ONEK) > 0 AND LEFT(@SP_S_TRIM, LEN(@SP_S_ONEK)) = @SP_S_ONEK
                      THEN SUBSTRING(@SP_S_TRIM, LEN(@SP_S_ONEK) + 1, 50)
                    ELSE @SP_S_TRIM
                  END;
                  IF LEN(@SP_S_NUM) > 1 AND LEFT(@SP_S_NUM, 1) = '0'
                  BEGIN
                    SET @SP_S_NUM = CAST(ISNULL(@FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@SP_S_NUM, 2, 50);
                    SET @SERI_NO = LEFT(@SP_S_ONEK + @SP_S_NUM, 20);
                  END;
                END;

                -- Numaratör tablosunda tanımlı değilse son seri nodan türet
                IF @SERI_NO IS NULL OR LEN(LTRIM(RTRIM(@SERI_NO))) = 0
                BEGIN
                  DECLARE @SON_KAYITLI_SERI VARCHAR(20) = NULL;
                  SELECT TOP 1 @SON_KAYITLI_SERI = SERI_NO 
                  FROM TODVZ_FIS 
                  WHERE TIP = @TIP AND SERI_NO IS NOT NULL AND LEN(SERI_NO) > 0 
                  ORDER BY FIS_ID DESC;

                  IF @SON_KAYITLI_SERI IS NOT NULL AND ISNUMERIC(RIGHT(RTRIM(@SON_KAYITLI_SERI), 6)) = 1
                  BEGIN
                    SET @SERI_NO = LEFT(RTRIM(@SON_KAYITLI_SERI), LEN(RTRIM(@SON_KAYITLI_SERI)) - 6) + RIGHT('000000' + CAST(ISNULL(TRY_CAST(RIGHT(RTRIM(@SON_KAYITLI_SERI), 6) AS INT), 0) + 1 AS VARCHAR(10)), 6);
                  END
                  ELSE
                  BEGIN
                    SET @SERI_NO = CASE @TIP WHEN 0 THEN 'A' ELSE 'S' END + RIGHT('000000000' + CAST(ISNULL((SELECT MAX(FIS_ID) FROM TODVZ_FIS), 0) + 1 AS VARCHAR(10)), 9);
                  END;
                END;

                -- Otomatik üretilen seri no TODVZ_FIS veya TODVZ_FIS_ARBITRAJ içinde zaten varsa çakışmayan sıradaki numaraya ilerle
                DECLARE @SP_SERI_RETRY INT = 0;
                WHILE @SP_SERI_RETRY < 200 AND @SERI_NO IS NOT NULL AND (
                  EXISTS(SELECT 1 FROM TODVZ_FIS WHERE SERI_NO = @SERI_NO)
                  OR (OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ', 'U') IS NOT NULL AND EXISTS(SELECT 1 FROM TODVZ_FIS_ARBITRAJ WHERE SERI_NO = @SERI_NO))
                )
                BEGIN
                  SET @SP_SERI_RETRY = @SP_SERI_RETRY + 1;
                  DECLARE @SP_PREV_SERI VARCHAR(20) = @SERI_NO;
                  IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
                  BEGIN
                    SET @SERI_NO = NULL;
                    BEGIN TRY
                      EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @NUMERATOR_TURU, @SERI_NO OUTPUT, @NUM_YAZICI_ID_SERI, @SAYFA_SAYISI, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
                    END TRY
                    BEGIN CATCH
                    END CATCH;
                  END;
                  IF @SERI_NO IS NULL OR LEN(LTRIM(RTRIM(@SERI_NO))) = 0 OR @SERI_NO = @SP_PREV_SERI
                  BEGIN
                    DECLARE @SP_INC_DIGITS VARCHAR(30) = '';
                    DECLARE @SP_INC_PREFIX VARCHAR(30) = '';
                    DECLARE @SP_INC_I INT = 1;
                    WHILE @SP_INC_I <= LEN(RTRIM(@SP_PREV_SERI))
                    BEGIN
                      DECLARE @SP_INC_CH CHAR(1) = SUBSTRING(RTRIM(@SP_PREV_SERI), @SP_INC_I, 1);
                      IF @SP_INC_CH LIKE '[0-9]'
                        SET @SP_INC_DIGITS = @SP_INC_DIGITS + @SP_INC_CH;
                      ELSE IF LEN(@SP_INC_DIGITS) = 0
                        SET @SP_INC_PREFIX = @SP_INC_PREFIX + @SP_INC_CH;
                      SET @SP_INC_I = @SP_INC_I + 1;
                    END;
                    DECLARE @SP_INC_DLEN INT = CASE WHEN LEN(@SP_INC_DIGITS) > 0 THEN LEN(@SP_INC_DIGITS) ELSE 6 END;
                    DECLARE @SP_INC_NUM BIGINT = ISNULL(TRY_CAST(@SP_INC_DIGITS AS BIGINT), 0) + 1;
                    DECLARE @SP_INC_STR VARCHAR(30) = CAST(@SP_INC_NUM AS VARCHAR(30));
                    IF LEN(@SP_INC_STR) < @SP_INC_DLEN
                      SET @SP_INC_STR = REPLICATE('0', @SP_INC_DLEN - LEN(@SP_INC_STR)) + @SP_INC_STR;
                    SET @SERI_NO = LEFT(ISNULL(@SP_INC_PREFIX, '') + @SP_INC_STR, 20);
                  END;
                END;

                IF @SERI_NO IS NOT NULL
                BEGIN
                  SET @SATIR_NO = 0;
                  DECLARE @DIGITS_SERI VARCHAR(30) = '';
                  DECLARE @PREFIX_SERI VARCHAR(30) = '';
                  DECLARE @P_IDX INT = 1;
                  WHILE @P_IDX <= LEN(RTRIM(@SERI_NO))
                  BEGIN
                    DECLARE @CH_SERI CHAR(1) = SUBSTRING(RTRIM(@SERI_NO), @P_IDX, 1);
                    IF @CH_SERI LIKE '[0-9]'
                      SET @DIGITS_SERI = @DIGITS_SERI + @CH_SERI;
                    ELSE IF LEN(@DIGITS_SERI) = 0
                      SET @PREFIX_SERI = @PREFIX_SERI + @CH_SERI;
                    SET @P_IDX = @P_IDX + 1;
                  END;

                  DECLARE @SERI_DIGIT_LEN INT = LEN(@DIGITS_SERI);
                  IF @SERI_DIGIT_LEN > 0
                    SET @SAYAC = TRY_CAST(@DIGITS_SERI AS BIGINT);
                  ELSE
                    SET @SAYAC = 1;
                  IF @SAYAC IS NULL SET @SAYAC = 1;

                  SET @NO = @SERI_NO;
                  WHILE @SATIR_NO < @SATIR_SAYISI
                  BEGIN
                    UPDATE #TODVZ_ISKELE_FIS_SATIRI SET SERI_NO = @NO WHERE SATIR_NO = @SATIR_NO AND (SERI_NO IS NULL OR LEN(RTRIM(SERI_NO)) = 0);
                    SET @SATIR_NO = @SATIR_NO + 1;
                    SET @SAYAC = @SAYAC + 1;
                    DECLARE @RAW_SERI_STR VARCHAR(30) = CAST(@SAYAC AS VARCHAR(30));
                    IF @ONUNE_SIFIR_KOY = 1 AND LEN(@RAW_SERI_STR) < @SERI_DIGIT_LEN
                      SET @RAW_SERI_STR = REPLICATE('0', @SERI_DIGIT_LEN - LEN(@RAW_SERI_STR)) + @RAW_SERI_STR;
                    SET @NO = ISNULL(@PREFIX_SERI, '') + @RAW_SERI_STR;
                  END;
                END;
              END;

              -- BELGE NO ÜRETİMİ (G- Numaratörler: e-Alış #1..#4 -> TUR 14..17, e-Satış #1..#4 -> TUR 18..21; 16 hane)
              IF (@BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@BELGE_NO))) = 0)
              BEGIN
                DECLARE @SP_EBELGE_TUR INT = 14 + @TIP * 4 + ISNULL(@FIS_DIZAYN_TIPI, 0);
                IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL AND EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @SP_EBELGE_TUR)
                BEGIN
                  SET @NUMERATOR_TURU = @SP_EBELGE_TUR;
                  SET @YAZICI_ID = NULL;
                END
                ELSE IF @E_DOVIZ_FIS_BASLANGIC_TARIHI IS NOT NULL AND @TARIH >= @E_DOVIZ_FIS_BASLANGIC_TARIHI
                BEGIN
                  SET @NUMERATOR_TURU = @SP_EBELGE_TUR;
                  SET @YAZICI_ID = NULL;
                END
                ELSE SET @NUMERATOR_TURU = CASE @TIP WHEN 0 THEN 8 ELSE 9 END;

                IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
                BEGIN
                  BEGIN TRY
                    EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @NUMERATOR_TURU, @BELGE_NO OUTPUT, @YAZICI_ID, @SAYFA_SAYISI, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
                  END TRY
                  BEGIN CATCH
                  END CATCH;

                  -- Eğer e-belge numeratöründen numara üretilemediyse standart belge numeratöründen (TUR 8 veya 9) üret
                  IF (@BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@BELGE_NO))) = 0) AND @NUMERATOR_TURU NOT IN (8, 9)
                  BEGIN
                    DECLARE @STD_FALLBACK_TUR INT = CASE @TIP WHEN 0 THEN 8 ELSE 9 END;
                    BEGIN TRY
                      EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @STD_FALLBACK_TUR, @BELGE_NO OUTPUT, @YAZICI_ID, @SAYFA_SAYISI, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
                    END TRY
                    BEGIN CATCH
                    END CATCH;
                  END;
                END;

                IF @DONUS_KODU = 1
                BEGIN
                  SET @HATA_MESAJI = 'Numeratör bitiş sayısını geçmiş';
                  GOTO UNDO;
                END;

                -- Önüne 0 konulduysa ilk 0'ı fiş dizayn tipi (0,1,2,3) yap
                IF @ONUNE_SIFIR_KOY = 1 AND @BELGE_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@BELGE_NO))) > 0
                BEGIN
                  DECLARE @SP_B_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@ONEK, '')));
                  DECLARE @SP_B_TRIM VARCHAR(50) = LTRIM(RTRIM(@BELGE_NO));
                  DECLARE @SP_B_NUM VARCHAR(50) = CASE
                    WHEN LEN(@SP_B_ONEK) > 0 AND LEFT(@SP_B_TRIM, LEN(@SP_B_ONEK)) = @SP_B_ONEK
                      THEN SUBSTRING(@SP_B_TRIM, LEN(@SP_B_ONEK) + 1, 50)
                    ELSE @SP_B_TRIM
                  END;
                  IF LEN(@SP_B_NUM) > 1 AND LEFT(@SP_B_NUM, 1) = '0'
                  BEGIN
                    SET @SP_B_NUM = CAST(ISNULL(@FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@SP_B_NUM, 2, 50);
                    SET @BELGE_NO = LEFT(@SP_B_ONEK + @SP_B_NUM, 50);
                  END;
                END;

                IF @BELGE_NO IS NOT NULL
                BEGIN
                  SET @SATIR_NO = 0;
                  DECLARE @DIGITS_BELGE VARCHAR(30) = '';
                  DECLARE @PREFIX_BELGE VARCHAR(30) = '';
                  DECLARE @B_IDX INT = 1;
                  WHILE @B_IDX <= LEN(RTRIM(@BELGE_NO))
                  BEGIN
                    DECLARE @CH_B CHAR(1) = SUBSTRING(RTRIM(@BELGE_NO), @B_IDX, 1);
                    IF @CH_B LIKE '[0-9]'
                      SET @DIGITS_BELGE = @DIGITS_BELGE + @CH_B;
                    ELSE IF LEN(@DIGITS_BELGE) = 0
                      SET @PREFIX_BELGE = @PREFIX_BELGE + @CH_B;
                    SET @B_IDX = @B_IDX + 1;
                  END;

                  DECLARE @BELGE_DIGIT_LEN INT = LEN(@DIGITS_BELGE);
                  IF @BELGE_DIGIT_LEN > 0
                    SET @SAYAC = TRY_CAST(@DIGITS_BELGE AS BIGINT);
                  ELSE
                    SET @SAYAC = 1;
                  IF @SAYAC IS NULL SET @SAYAC = 1;

                  SET @NO = @BELGE_NO;
                  WHILE @SATIR_NO < @SATIR_SAYISI
                  BEGIN
                    UPDATE #TODVZ_ISKELE_FIS_SATIRI SET BELGE_NO = @NO WHERE SATIR_NO = @SATIR_NO AND (BELGE_NO IS NULL OR LEN(RTRIM(BELGE_NO)) = 0);
                    SET @SATIR_NO = @SATIR_NO + 1;
                    SET @SAYAC = @SAYAC + 1;
                    DECLARE @RAW_BELGE_STR VARCHAR(30) = CAST(@SAYAC AS VARCHAR(30));
                    IF @ONUNE_SIFIR_KOY = 1 AND LEN(@RAW_BELGE_STR) < @BELGE_DIGIT_LEN
                      SET @RAW_BELGE_STR = REPLICATE('0', @BELGE_DIGIT_LEN - LEN(@RAW_BELGE_STR)) + @RAW_BELGE_STR;
                    SET @NO = ISNULL(@PREFIX_BELGE, '') + @RAW_BELGE_STR;
                  END;
                END;
              END;

              IF @E_DOVIZ_FIS_BASLANGIC_TARIHI IS NOT NULL AND @TARIH >= @E_DOVIZ_FIS_BASLANGIC_TARIHI
              BEGIN
                SELECT @HATA_MESAJI = LTRIM(STR(SATIR_NO + 1)) +
                  CASE WHEN @FIS_ID IS NOT NULL
                    THEN '. Satırın e-belge numarası üretilemiyor. Çünkü fiş daha önce girilmiş ve e-belge numaraları verilmiş.'
                    ELSE '. Satırın e-belge numarası üretilemiyor. Çünkü ilgili numeratörler tanımlanmamış.'
                  END
                FROM #TODVZ_ISKELE_FIS_SATIRI
                WHERE BELGE_NO IS NULL;
                IF @HATA_MESAJI IS NOT NULL GOTO UNDO;
              END;

              IF @SERI_NO IS NULL
              BEGIN
                SET @HATA_MESAJI = 'Seri noyu boş geçemezsiniz';
                GOTO UNDO;
              END
              ELSE IF @YENI_KAYIT = 1 AND EXISTS(SELECT 1 FROM TODVZ_FIS WHERE SERI_NO = @SERI_NO)
              BEGIN
                SET @HATA_MESAJI = RTRIM(@SERI_NO) + ' bu seri no daha önce kaydedilmiş';
                GOTO UNDO;
              END
              ELSE IF @YENI_KAYIT = 0 AND EXISTS(SELECT 1 FROM TODVZ_FIS WHERE FIS_ID <> @FIS_ID AND SERI_NO = @SERI_NO)
              BEGIN
                SET @HATA_MESAJI = RTRIM(@SERI_NO) + ' bu seri no daha önce kaydedilmiş';
                GOTO UNDO;
              END;
            END
            ELSE 
            BEGIN /*Ofis.Sarrafiye programı*/
              DECLARE @E_BELGE_AKTIF BIT = 0;
              IF EXISTS(SELECT 1 FROM TODVZ_TANIM WHERE E_BELGE_BASLANGIC_TARIHI <= @TARIH) SET @E_BELGE_AKTIF = 1;
              
              IF @E_BELGE_AKTIF = 1
              BEGIN
                IF @TIP = 0
                BEGIN
                  IF @BELGE_TURU = 0 SET @NUMERATOR_TURU = 22;
                  ELSE IF @BELGE_TURU = 1 SET @NUMERATOR_TURU = 26;
                END
                ELSE BEGIN
                  IF @BELGE_TURU = 0 SET @NUMERATOR_TURU = 23;
                  ELSE IF @BELGE_TURU = 1 SET @NUMERATOR_TURU = 25;
                  ELSE SET @NUMERATOR_TURU = 24;
                END;
              END
              ELSE SET @NUMERATOR_TURU = CASE @TIP WHEN 0 THEN 22 ELSE 23 END;

              IF @NUMERATOR_TURU IS NOT NULL AND ISNULL(@BELGE_NO,'') = ''
              BEGIN
                IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
                BEGIN
                  BEGIN TRY
                    EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @NUMERATOR_TURU, @BELGE_NO OUTPUT, NULL, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
                  END TRY
                  BEGIN CATCH
                  END CATCH;
                END;
                IF @DONUS_KODU = 1
                BEGIN
                  SET @HATA_MESAJI = 'Numeratör bitiş sayısını geçmiş';
                  GOTO UNDO;
                END;
              END;

              IF (@SERI_NO IS NULL OR LEN(ISNULL(@SERI_NO,'')) = 0)
              BEGIN
                DECLARE @SARRAF_NUM_TUR INT = CASE @TIP WHEN 0 THEN 0 ELSE 4 END;
                DECLARE @SARRAF_YAZICI_ID INT = NULL;
                IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
                BEGIN
                  SELECT TOP 1 @SARRAF_YAZICI_ID = YAZICI_ID 
                  FROM TODVZ_NUMERATOR 
                  WHERE TUR = @SARRAF_NUM_TUR 
                  ORDER BY CASE WHEN YAZICI_ID IS NOT NULL THEN 0 ELSE 1 END;
                END;

                IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
                BEGIN
                  BEGIN TRY
                    EXEC SODVZ_NUMERATOR_URET @SARRAF_NUM_TUR, @SERI_NO OUTPUT, @SARRAF_YAZICI_ID, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
                  END TRY
                  BEGIN CATCH
                  END CATCH;
                END;

                IF @SERI_NO IS NULL
                BEGIN
                  SET @SERI_NO = CASE @TIP WHEN 0 THEN 'A' ELSE 'S' END + RIGHT('000000000' + CAST(ISNULL((SELECT MAX(FIS_ID) FROM TODVZ_FIS), 0) + 1 AS VARCHAR(10)), 9);
                END;
                UPDATE #TODVZ_ISKELE_FIS_SATIRI SET SERI_NO = @SERI_NO WHERE SERI_NO IS NULL OR LEN(RTRIM(SERI_NO)) = 0;

                IF (@BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@BELGE_NO))) = 0)
                BEGIN
                  DECLARE @SARRAF_BELGE_NUM_TUR INT = CASE @TIP WHEN 0 THEN 8 ELSE 9 END;
                  IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
                  BEGIN
                    BEGIN TRY
                      EXEC SODVZ_NUMERATOR_URET @SARRAF_BELGE_NUM_TUR, @BELGE_NO OUTPUT, @SARRAF_YAZICI_ID, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
                    END TRY
                    BEGIN CATCH
                    END CATCH;
                    IF @BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@BELGE_NO))) = 0
                    BEGIN
                      BEGIN TRY
                        EXEC SODVZ_NUMERATOR_URET @SARRAF_BELGE_NUM_TUR, @BELGE_NO OUTPUT, NULL, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
                      END TRY
                      BEGIN CATCH
                      END CATCH;
                    END;
                  END;
                  IF @BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@BELGE_NO))) = 0
                  BEGIN
                    SET @BELGE_NO = CASE @TIP WHEN 0 THEN 'B-A' ELSE 'B-S' END + RIGHT('000000000' + CAST(ISNULL((SELECT MAX(FIS_ID) FROM TODVZ_FIS), 0) + 1 AS VARCHAR(10)), 9);
                  END;
                  UPDATE #TODVZ_ISKELE_FIS_SATIRI SET BELGE_NO = @BELGE_NO WHERE BELGE_NO IS NULL OR LEN(RTRIM(BELGE_NO)) = 0;
                END;
              END;
            END;

            DECLARE @SINIR_TABLO_TURU TINYINT = CASE WHEN LEFT(ISNULL(@ISTATISTIK_KODU,' '), 1) IN ('A', 'T') THEN 1 ELSE 0 END;
            IF EXISTS(SELECT 1 FROM sys.tables WHERE name = 'TODVZ_TANIM_VERGI_SINIRI') 
               AND EXISTS(SELECT 1 FROM TODVZ_TANIM_VERGI_SINIRI WHERE TUR = @SINIR_TABLO_TURU) 
               AND @FIS_DIZAYN_TIPI <> 1
            BEGIN
              IF OBJECT_ID('SODVZ_FIS_VERGI_SINIR_DEGERLERINI_KONTROL_ET') IS NOT NULL
              BEGIN
                EXEC SODVZ_FIS_VERGI_SINIR_DEGERLERINI_KONTROL_ET
                  @HATA_MESAJI OUTPUT, @SINIR_TABLO_TURU, @TARIH, @TOPLAM_TUTAR, @CARI_KART_ID,
                  @UNVAN, @GELIS_NEDENI, @KISILIK_TIPI, @UYRUK_ID, @ULKE_ID, @PASAPORT_NO,
                  @HUKUKI_YAPI_ID, @VERGI_DAIRESI_ID, @VERGI_KIMLIK_NO, @EPOSTA, @BABA_ADI,
                  @ADRES, @TELEFON_NO, @MESLEK_ID, @DOGUM_TARIHI, @DOGUM_YERI, @KIMLIK_SERI_NO,
                  @ANNE_ADI, @IL_ID, @ILCE_ID;
                IF LEN(@HATA_MESAJI) > 0 GOTO UNDO;
              END;
            END;

            BEGIN TRAN;
            IF (@FIS_ID IS NULL)
            BEGIN
              INSERT INTO TODVZ_FIS (
                VEZNE_ID, TIP, TARIH, ZAMAN, SERI_NO, BELGE_NO, GELIS_NEDENI, KUR_TURU,
                ISTATISTIK_ID, CARI_KART_ID, KAYITSIZ_MUSTERI_ID, UNVAN, KISILIK_TIPI,
                UYRUK_ID, ULKE_ID, PASAPORT_NO, HUKUKI_YAPI_ID, VERGI_DAIRESI_ID, VERGI_KIMLIK_NO,
                BABA_ADI, ADRES, ILCE_ID, POSTA_KODU_ID, IL_ID, VEKIL_TURU, VEKIL_KISILIK_TIPI,
                VEKIL_ADI, VEKIL_KIMLIK_NO, TOPLAM_TUTAR, YUVARLAMA, ODEME_TUTARI, BANKA_HESABI_ID,
                KMV_UYGULAMA_SEKLI, EPOSTA, MERKEZ_USD_KURU, GISE_USD_KURU, GM_BEYANNAME_TARIH,
                GM_BEYANNAME_NO, GM_DOVIZ_TARIH, GM_DOVIZ_SAYI, GM_TEYIT_TARIH, GM_TEYIT_SAYI,
                GM_FATURA_NO, ARBITRAJ_ID, IS_ARBITRAJ, TELEFON_NO, MESLEK_ID, DOGUM_TARIHI, DOGUM_YERI,
                KIMLIK_SERI_NO, ANNE_ADI, IPTAL, IPTAL_TARIHI, MASAK_LISTESINDE_VAR,
                SUPHELI_ISLEMLER_YETKILI_ID, YUVARLAMA_ARALIGI, YUVARLAMA_ESIGI, E_FATURA_POSTA_KUTUSU,
                BELGE_TURU, E_FATURA_ETTN, KIMLIK_GECERLILIK_TARIHI, KIMLIK_BELGE_TURU,
                EKLEYEN_ID, EKLEME_ZAMANI, GUNCELLEYEN_ID, GUNCELLEME_ZAMANI, GUID
              )
              VALUES (
                @VEZNE_ID, @TIP, @TARIH, @ZAMAN, @SERI_NO, @BELGE_NO, @GELIS_NEDENI, @KUR_TURU,
                @ISTATISTIK_ID, @CARI_KART_ID, @KAYITSIZ_MUSTERI_ID, @UNVAN, @KISILIK_TIPI,
                @UYRUK_ID, @ULKE_ID, @PASAPORT_NO, @HUKUKI_YAPI_ID, @VERGI_DAIRESI_ID, @VERGI_KIMLIK_NO,
                @BABA_ADI, @ADRES, @ILCE_ID, @POSTA_KODU_ID, @IL_ID, @VEKIL_TURU, @VEKIL_KISILIK_TIPI,
                @VEKIL_ADI, @VEKIL_KIMLIK_NO, @TOPLAM_TUTAR, @YUVARLAMA, @ODEME_TUTARI, @BANKA_HESABI_ID,
                @KMV_UYGULAMA_SEKLI, @EPOSTA, @MERKEZ_USD_KURU, @GISE_USD_KURU, @GM_BEYANNAME_TARIH,
                @GM_BEYANNAME_NO, @GM_DOVIZ_TARIH, @GM_DOVIZ_SAYI, @GM_TEYIT_TARIH, @GM_TEYIT_SAYI,
                @GM_FATURA_NO, @ARBITRAJ_ID, CASE WHEN @IS_ARBITRAJ = 1 OR @GELIS_NEDENI LIKE '%Arbitraj%' THEN 1 ELSE 0 END, @TELEFON_NO, @MESLEK_ID, @DOGUM_TARIHI, @DOGUM_YERI,
                @KIMLIK_SERI_NO, @ANNE_ADI, @IPTAL, @IPTAL_TARIHI, @MASAK_LISTESINDE_VAR,
                @SUPHELI_ISLEMLER_YETKILI_ID, @YUVARLAMA_ARALIGI, @YUVARLAMA_ESIGI, @E_FATURA_POSTA_KUTUSU,
                @BELGE_TURU, NEWID(), @KIMLIK_GECERLILIK_TARIHI, @KIMLIK_BELGE_TURU,
                @KULLANICI_ID, @SIMDIKI_ZAMAN, @KULLANICI_ID, @SIMDIKI_ZAMAN,
                CASE WHEN @GUID IS NOT NULL THEN @GUID ELSE NEWID() END
              );
              IF @@ERROR <> 0
              BEGIN
                SET @HATA_MESAJI = 'Fiş kaydedilemedi';
                GOTO UNDO;
              END;
              SET @FIS_ID = SCOPE_IDENTITY();
            END
            ELSE BEGIN
              IF @GUID IS NULL AND EXISTS(SELECT 1 FROM TODVZ_FIS_SATIRI WHERE FIS_ID = @FIS_ID AND ISNULL(E_BELGE_DURUMU,0) = 1)
              BEGIN
                SET @HATA_MESAJI = 'GİB e gönderilen fişleri değiştiremezsiniz.';
                GOTO UNDO;
              END;

              -- Düzeltme: fişin eski vezne etkisi geri alınır, yenisi aşağıda uygulanır (rapor denetimi 01.10.2026 — önceden geri alınmadığı için
              -- her düzeltme bakiyeyi ikinci kez işliyordu). Kural uygulama kuralıyla aynı: satırda banka hesabı yoksa döviz, başlıkta banka hesabı yoksa TL ödemesi.
              DECLARE @TL_PARA_ID_E INT = ISNULL((SELECT TOP 1 PARA_ID FROM TODVZ_PARA WHERE UPPER(LTRIM(RTRIM(KOD))) IN ('TL', 'TRY', 'TRL') ORDER BY PARA_ID ASC), 1);
              DECLARE @E_VEZNE_ID INT, @E_TIP TINYINT, @E_IPTAL BIT, @E_BANKA INT, @E_ODEME FLOAT;
              SELECT @E_VEZNE_ID = VEZNE_ID, @E_TIP = TIP, @E_IPTAL = ISNULL(IPTAL, 0), @E_BANKA = BANKA_HESABI_ID, @E_ODEME = ISNULL(ODEME_TUTARI, 0)
                FROM TODVZ_FIS WHERE FIS_ID = @FIS_ID;
              IF @E_IPTAL = 0 AND @E_VEZNE_ID IS NOT NULL
              BEGIN
                DECLARE @E_ETKI TABLE (PARA_ID INT, M FLOAT);
                INSERT INTO @E_ETKI (PARA_ID, M)
                  SELECT PARA_ID, SUM(CASE @E_TIP WHEN 0 THEN MIKTAR ELSE -MIKTAR END) FROM TODVZ_FIS_SATIRI
                  WHERE FIS_ID = @FIS_ID AND BANKA_HESABI_ID IS NULL GROUP BY PARA_ID;
                IF @E_ODEME <> 0 AND (@E_BANKA IS NULL OR @E_ODEME > 0)
                  INSERT INTO @E_ETKI (PARA_ID, M) VALUES (@TL_PARA_ID_E, CASE @E_TIP WHEN 1 THEN @E_ODEME ELSE -@E_ODEME END);
                UPDATE B SET MIKTAR = B.MIKTAR - E.M
                  FROM TODVZ_VEZNE_BAKIYE B JOIN (SELECT PARA_ID, SUM(M) M FROM @E_ETKI GROUP BY PARA_ID) E ON E.PARA_ID = B.PARA_ID
                  WHERE B.VEZNE_ID = @E_VEZNE_ID;
                INSERT INTO TODVZ_VEZNE_BAKIYE (VEZNE_ID, PARA_ID, MIKTAR)
                  SELECT @E_VEZNE_ID, E.PARA_ID, -E.M FROM (SELECT PARA_ID, SUM(M) M FROM @E_ETKI GROUP BY PARA_ID) E
                  WHERE NOT EXISTS (SELECT 1 FROM TODVZ_VEZNE_BAKIYE B WHERE B.VEZNE_ID = @E_VEZNE_ID AND B.PARA_ID = E.PARA_ID);
              END;

              UPDATE TODVZ_FIS SET 
                VEZNE_ID = @VEZNE_ID, TIP = @TIP, TARIH = @TARIH, ZAMAN = @ZAMAN,
                SERI_NO = @SERI_NO, BELGE_NO = @BELGE_NO, GELIS_NEDENI = @GELIS_NEDENI,
                KUR_TURU = @KUR_TURU, ISTATISTIK_ID = @ISTATISTIK_ID, CARI_KART_ID = @CARI_KART_ID,
                KAYITSIZ_MUSTERI_ID = @KAYITSIZ_MUSTERI_ID, UNVAN = @UNVAN, KISILIK_TIPI = @KISILIK_TIPI,
                UYRUK_ID = @UYRUK_ID, ULKE_ID = @ULKE_ID, PASAPORT_NO = @PASAPORT_NO,
                HUKUKI_YAPI_ID = @HUKUKI_YAPI_ID, VERGI_DAIRESI_ID = @VERGI_DAIRESI_ID,
                VERGI_KIMLIK_NO = @VERGI_KIMLIK_NO, BABA_ADI = @BABA_ADI, ADRES = @ADRES,
                ILCE_ID = @ILCE_ID, POSTA_KODU_ID = @POSTA_KODU_ID, IL_ID = @IL_ID,
                VEKIL_TURU = @VEKIL_TURU, VEKIL_KISILIK_TIPI = @VEKIL_KISILIK_TIPI,
                VEKIL_ADI = @VEKIL_ADI, VEKIL_KIMLIK_NO = @VEKIL_KIMLIK_NO,
                TOPLAM_TUTAR = @TOPLAM_TUTAR, YUVARLAMA = @YUVARLAMA, ODEME_TUTARI = @ODEME_TUTARI,
                BANKA_HESABI_ID = @BANKA_HESABI_ID, KMV_UYGULAMA_SEKLI = @KMV_UYGULAMA_SEKLI,
                EPOSTA = @EPOSTA, MERKEZ_USD_KURU = @MERKEZ_USD_KURU, GISE_USD_KURU = @GISE_USD_KURU,
                GM_BEYANNAME_TARIH = @GM_BEYANNAME_TARIH, GM_BEYANNAME_NO = @GM_BEYANNAME_NO,
                GM_DOVIZ_TARIH = @GM_DOVIZ_TARIH, GM_DOVIZ_SAYI = @GM_DOVIZ_SAYI,
                GM_TEYIT_TARIH = @GM_TEYIT_TARIH, GM_TEYIT_SAYI = @GM_TEYIT_SAYI,
                GM_FATURA_NO = @GM_FATURA_NO, ARBITRAJ_ID = @ARBITRAJ_ID,
                IS_ARBITRAJ = CASE WHEN @IS_ARBITRAJ = 1 OR @GELIS_NEDENI LIKE '%Arbitraj%' THEN 1 ELSE 0 END,
                TELEFON_NO = @TELEFON_NO,
                MESLEK_ID = @MESLEK_ID, DOGUM_TARIHI = @DOGUM_TARIHI, DOGUM_YERI = @DOGUM_YERI,
                KIMLIK_SERI_NO = @KIMLIK_SERI_NO, ANNE_ADI = @ANNE_ADI, IPTAL = @IPTAL,
                IPTAL_TARIHI = @IPTAL_TARIHI, MASAK_LISTESINDE_VAR = @MASAK_LISTESINDE_VAR,
                YUVARLAMA_ARALIGI = @YUVARLAMA_ARALIGI, YUVARLAMA_ESIGI = @YUVARLAMA_ESIGI,
                E_FATURA_POSTA_KUTUSU = @E_FATURA_POSTA_KUTUSU, BELGE_TURU = @BELGE_TURU,
                KIMLIK_GECERLILIK_TARIHI = @KIMLIK_GECERLILIK_TARIHI, KIMLIK_BELGE_TURU = @KIMLIK_BELGE_TURU,
                GUNCELLEYEN_ID = @KULLANICI_ID, GUNCELLEME_ZAMANI = @SIMDIKI_ZAMAN
              WHERE FIS_ID = @FIS_ID;

              IF @@ERROR <> 0
              BEGIN
                SET @HATA_MESAJI = 'Fiş kaydedilemedi';
                GOTO UNDO;
              END;

              DELETE FROM TODVZ_FIS_SATIRI WHERE FIS_ID = @FIS_ID;
            END;

            INSERT INTO TODVZ_FIS_SATIRI (
              FIS_ID, SATIR_NO, MIKTAR, PARA_ID, KUR, ISCILIK, GISE_KURU, TUTAR,
              KOMISYON_ORANI, KOMISYON, BMV_ORANI, BMV, KMV_ORANI, KMV, KDV_ORANI, KDV,
              BANKA_HESABI_ID, SERI_NO, BELGE_NO, ETTN, E_BELGE_DURUMU, E_BELGE_HATA_ACIKLAMASI
            )
            SELECT 
              @FIS_ID, SATIR_NO, MIKTAR, PARA_ID, KUR, ISCILIK, GISE_KURU, TUTAR,
              KOMISYON_ORANI, KOMISYON, BMV_ORANI, BMV, KMV_ORANI, KMV, KDV_ORANI, KDV,
              BANKA_HESABI_ID, SERI_NO, BELGE_NO, ETTN, E_BELGE_DURUMU, E_BELGE_HATA_ACIKLAMASI
            FROM #TODVZ_ISKELE_FIS_SATIRI;

            IF @@ERROR <> 0
            BEGIN
              SET @HATA_MESAJI = 'Fiş satırları kaydedilemedi';
              GOTO UNDO;
            END;

            IF @IPTAL = 0
            BEGIN
              DECLARE C_EKLENEN CURSOR LOCAL FOR
                SELECT PARA_ID, MIKTAR FROM #TODVZ_ISKELE_FIS_SATIRI WHERE BANKA_HESABI_ID IS NULL;
              DECLARE @C_PARA_ID INT;
              DECLARE @C_MIKTAR DECIMAL(18,4);
              OPEN C_EKLENEN;
              FETCH NEXT FROM C_EKLENEN INTO @C_PARA_ID, @C_MIKTAR;
              WHILE @@FETCH_STATUS = 0
              BEGIN
                UPDATE TODVZ_VEZNE_BAKIYE
                  SET MIKTAR = MIKTAR + CASE @TIP WHEN 0 THEN @C_MIKTAR ELSE -@C_MIKTAR END
                  WHERE VEZNE_ID = @VEZNE_ID AND PARA_ID = @C_PARA_ID;
                IF @@ROWCOUNT = 0
                  INSERT INTO TODVZ_VEZNE_BAKIYE(VEZNE_ID, PARA_ID, MIKTAR)
                    VALUES(@VEZNE_ID, @C_PARA_ID, CASE @TIP WHEN 0 THEN @C_MIKTAR ELSE -@C_MIKTAR END);
                FETCH NEXT FROM C_EKLENEN INTO @C_PARA_ID, @C_MIKTAR;
              END;
              CLOSE C_EKLENEN;
              DEALLOCATE C_EKLENEN;

              DECLARE @TL_PARA_ID_Y INT = ISNULL((SELECT TOP 1 PARA_ID FROM TODVZ_PARA WHERE UPPER(LTRIM(RTRIM(KOD))) IN ('TL', 'TRY', 'TRL') ORDER BY PARA_ID ASC), 1);
              IF @ODEME_TUTARI <> 0 AND (@BANKA_HESABI_ID IS NULL OR @ODEME_TUTARI > 0)
              BEGIN
                UPDATE TODVZ_VEZNE_BAKIYE
                  SET MIKTAR = MIKTAR + CASE @TIP WHEN 1 THEN @ODEME_TUTARI ELSE -@ODEME_TUTARI END
                  WHERE VEZNE_ID = @VEZNE_ID AND PARA_ID = @TL_PARA_ID_Y;
                IF @@ROWCOUNT = 0
                  INSERT INTO TODVZ_VEZNE_BAKIYE(VEZNE_ID, PARA_ID, MIKTAR)
                    VALUES(@VEZNE_ID, @TL_PARA_ID_Y, CASE @TIP WHEN 1 THEN @ODEME_TUTARI ELSE -@ODEME_TUTARI END);
              END;
            END;

            COMMIT TRAN;
            DELETE #TODVZ_ISKELE_FIS_SATIRI;
            RETURN 0;

          UNDO:
            IF @@TRANCOUNT > 0 ROLLBACK TRAN;
            DELETE #TODVZ_ISKELE_FIS_SATIRI;
            RAISERROR (@HATA_MESAJI, 16, 1);
            RETURN 1;
          END
        `);
                logger.info("[DovizFisSqlRepository] SODVZ_FIS_KAYDET prosedürü güncellendi (Otomatik Seri No desteği aktif).");
            }
            catch (spErr) {
                logger.warn("[DovizFisSqlRepository] SODVZ_FIS_KAYDET güncellenemedi, batch pre-assign devrede:", spErr);
            }
        }
        catch (err) {
            logger.warn("DovizFisSqlRepository.ensureTablesAndProceduresExist warning:", err);
        }
    }
    /**
     * Arbitraj karşı bacağı için kendi işlem yönünün (0=Alış / 1=Satış) numeratöründen
     * ana fişten farklı ve çakışmayan SERI_NO + BELGE_NO üretir.
     * Mevcut / kullanıcı tarafından verilen numara boş değilse ve ana fiş veya önceki satırlarla
     * çakışmıyorsa olduğu gibi korunur.
     */
    static async resolveArbitrajDocNumbers(pool, legTip, istatistikId, tarih, requestedSeriNo, requestedBelgeNo, excludeSeriNos, excludeBelgeNos) {
        const cleanSeri = (requestedSeriNo || "").trim();
        const cleanBelge = (requestedBelgeNo || "").trim();
        const needSeri = !cleanSeri || excludeSeriNos.has(cleanSeri.toUpperCase());
        const needBelge = !cleanBelge || excludeBelgeNos.has(cleanBelge.toUpperCase());
        if (!needSeri && !needBelge) {
            return { seriNo: cleanSeri, belgeNo: cleanBelge };
        }
        const req = pool.request();
        const parsedDate = tarih instanceof Date ? tarih : new Date(tarih || Date.now());
        const safeDate = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
        req.input("LEG_TIP", sql.TinyInt, legTip);
        req.input("ISTATISTIK_ID", sql.Int, istatistikId || null);
        req.input("TARIH", sql.DateTime, safeDate);
        req.input("NEED_SERI", sql.Bit, needSeri ? 1 : 0);
        req.input("NEED_BELGE", sql.Bit, needBelge ? 1 : 0);
        req.input("INIT_SERI", sql.VarChar(30), needSeri ? null : cleanSeri.slice(0, 30));
        req.input("INIT_BELGE", sql.VarChar(50), needBelge ? null : cleanBelge.slice(0, 50));
        const res = await req.query(`
      DECLARE @FIS_DIZAYN_TIPI INT = 0;
      DECLARE @E_DOVIZ_FIS_BASLANGIC_TARIHI DATETIME = NULL;
      DECLARE @OUT_SERI VARCHAR(30) = @INIT_SERI;
      DECLARE @OUT_BELGE VARCHAR(50) = @INIT_BELGE;
      DECLARE @DONUS_KODU INT = 0;
      DECLARE @ONEK VARCHAR(30) = NULL;
      DECLARE @ONUNE_SIFIR_KOY TINYINT = 1;

      IF OBJECT_ID('TODVZ_ISTATISTIK') IS NOT NULL AND @ISTATISTIK_ID IS NOT NULL
      BEGIN
        SELECT TOP 1
          @FIS_DIZAYN_TIPI = ISNULL(FIS_DIZAYN_TIPI, 0)
        FROM TODVZ_ISTATISTIK
        WHERE ISTATISTIK_ID = @ISTATISTIK_ID;

        IF OBJECT_ID('TODVZ_TANIM') IS NOT NULL
        BEGIN
          SELECT TOP 1
            @E_DOVIZ_FIS_BASLANGIC_TARIHI = CASE ISNULL(@FIS_DIZAYN_TIPI, 0) + 1
              WHEN 1 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_1
              WHEN 2 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_2
              WHEN 3 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_3
              WHEN 4 THEN T.E_DOVIZ_FIS_BASLANGIC_TARIHI_4
            END
          FROM TODVZ_TANIM T;
        END;
      END;

      -- 1) SERI_NO üretimi (G- Numaratörler: Alış #1..#4 -> TUR 0..3, Satış #1..#4 -> TUR 4..7; 10 hane; öne 0 konduysa ilk hane fiş dizayn tipi)
      IF @NEED_SERI = 1
      BEGIN
        DECLARE @SERI_TUR INT = @LEG_TIP * 4 + ISNULL(@FIS_DIZAYN_TIPI, 0);
        IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @SERI_TUR)
        BEGIN
          IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @LEG_TIP * 4)
            SET @SERI_TUR = @LEG_TIP * 4;
          ELSE
          BEGIN
            SELECT TOP 1 @SERI_TUR = TUR
            FROM TODVZ_NUMERATOR
            WHERE TUR BETWEEN (@LEG_TIP * 4) AND (@LEG_TIP * 4 + 3)
            ORDER BY TUR ASC;
          END;
        END;
        DECLARE @SERI_YAZICI_ID INT = NULL;
        IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
        BEGIN
          SELECT TOP 1 @SERI_YAZICI_ID = YAZICI_ID
          FROM TODVZ_NUMERATOR
          WHERE TUR = @SERI_TUR AND YAZICI_ID IS NOT NULL
          ORDER BY YAZICI_ID DESC;
        END;

        IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
        BEGIN
          BEGIN TRY
            EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @SERI_TUR, @OUT_SERI OUTPUT, @SERI_YAZICI_ID, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
          END TRY
          BEGIN CATCH
          END CATCH;

          IF (@OUT_SERI IS NULL OR LEN(LTRIM(RTRIM(@OUT_SERI))) = 0) AND @SERI_YAZICI_ID IS NOT NULL
          BEGIN
            BEGIN TRY
              EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @SERI_TUR, @OUT_SERI OUTPUT, NULL, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;
          END;
        END;

        IF @OUT_SERI IS NOT NULL AND LEN(LTRIM(RTRIM(@OUT_SERI))) > 0 AND @ONUNE_SIFIR_KOY = 1
        BEGIN
          SET @OUT_SERI = LTRIM(RTRIM(@OUT_SERI));
          DECLARE @AS_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@ONEK, '')));
          DECLARE @AS_NUM VARCHAR(50) = CASE
            WHEN LEN(@AS_ONEK) > 0 AND LEFT(@OUT_SERI, LEN(@AS_ONEK)) = @AS_ONEK
              THEN SUBSTRING(@OUT_SERI, LEN(@AS_ONEK) + 1, 50)
            ELSE @OUT_SERI
          END;
          IF LEN(@AS_NUM) > 1 AND LEFT(@AS_NUM, 1) = '0'
          BEGIN
            SET @AS_NUM = CAST(ISNULL(@FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@AS_NUM, 2, 50);
            SET @OUT_SERI = LEFT(@AS_ONEK + @AS_NUM, 30);
          END;
        END;

        IF @OUT_SERI IS NULL OR LEN(LTRIM(RTRIM(@OUT_SERI))) = 0
        BEGIN
          DECLARE @LAST_SERI VARCHAR(30) = NULL;
          SELECT TOP 1 @LAST_SERI = SERI_NO
          FROM TODVZ_FIS
          WHERE TIP = @LEG_TIP AND SERI_NO IS NOT NULL AND LEN(LTRIM(RTRIM(SERI_NO))) > 0
          ORDER BY FIS_ID DESC;

          IF @LAST_SERI IS NOT NULL AND ISNUMERIC(RIGHT(RTRIM(@LAST_SERI), 6)) = 1
          BEGIN
            SET @OUT_SERI = LEFT(RTRIM(@LAST_SERI), LEN(RTRIM(@LAST_SERI)) - 6) +
              RIGHT('000000' + CAST(ISNULL(TRY_CAST(RIGHT(RTRIM(@LAST_SERI), 6) AS INT), 0) + 1 AS VARCHAR(10)), 6);
          END
          ELSE
          BEGIN
            SET @OUT_SERI = CASE @LEG_TIP WHEN 0 THEN 'A' ELSE 'S' END +
              RIGHT('000000000' + CAST(ISNULL((SELECT MAX(FIS_ID) FROM TODVZ_FIS), 0) + 1 AS VARCHAR(10)), 9);
          END;
        END;

        -- Çakışma kontrolü (TODVZ_FIS ve TODVZ_FIS_ARBITRAJ)
        DECLARE @S_RETRY INT = 0;
        WHILE @S_RETRY < 200 AND @OUT_SERI IS NOT NULL AND (
          EXISTS(SELECT 1 FROM TODVZ_FIS WHERE SERI_NO = @OUT_SERI)
          OR EXISTS(SELECT 1 FROM TODVZ_FIS_ARBITRAJ WHERE SERI_NO = @OUT_SERI)
        )
        BEGIN
          SET @S_RETRY = @S_RETRY + 1;
          DECLARE @PREV_S VARCHAR(30) = @OUT_SERI;
          IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
          BEGIN
            SET @OUT_SERI = NULL;
            BEGIN TRY
              EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @SERI_TUR, @OUT_SERI OUTPUT, @SERI_YAZICI_ID, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;
            IF @OUT_SERI IS NOT NULL AND LEN(LTRIM(RTRIM(@OUT_SERI))) > 0 AND @ONUNE_SIFIR_KOY = 1
            BEGIN
              SET @OUT_SERI = LTRIM(RTRIM(@OUT_SERI));
              DECLARE @ASR_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@ONEK, '')));
              DECLARE @ASR_NUM VARCHAR(50) = CASE
                WHEN LEN(@ASR_ONEK) > 0 AND LEFT(@OUT_SERI, LEN(@ASR_ONEK)) = @ASR_ONEK
                  THEN SUBSTRING(@OUT_SERI, LEN(@ASR_ONEK) + 1, 50)
                ELSE @OUT_SERI
              END;
              IF LEN(@ASR_NUM) > 1 AND LEFT(@ASR_NUM, 1) = '0'
              BEGIN
                SET @ASR_NUM = CAST(ISNULL(@FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@ASR_NUM, 2, 50);
                SET @OUT_SERI = LEFT(@ASR_ONEK + @ASR_NUM, 30);
              END;
            END;
          END;
          IF @OUT_SERI IS NULL OR LEN(LTRIM(RTRIM(@OUT_SERI))) = 0 OR @OUT_SERI = @PREV_S
          BEGIN
            DECLARE @SD VARCHAR(30) = '', @SP VARCHAR(30) = '', @SI INT = 1;
            WHILE @SI <= LEN(RTRIM(@PREV_S))
            BEGIN
              DECLARE @SC CHAR(1) = SUBSTRING(RTRIM(@PREV_S), @SI, 1);
              IF @SC LIKE '[0-9]' SET @SD = @SD + @SC;
              ELSE IF LEN(@SD) = 0 SET @SP = @SP + @SC;
              SET @SI = @SI + 1;
            END;
            DECLARE @SDLEN INT = CASE WHEN LEN(@SD) > 0 THEN LEN(@SD) ELSE 6 END;
            DECLARE @SSTR VARCHAR(30) = CAST(ISNULL(TRY_CAST(@SD AS BIGINT), 0) + 1 AS VARCHAR(30));
            IF LEN(@SSTR) < @SDLEN SET @SSTR = REPLICATE('0', @SDLEN - LEN(@SSTR)) + @SSTR;
            SET @OUT_SERI = LEFT(ISNULL(@SP, '') + @SSTR, 30);
          END;
        END;
      END;

      -- 2) BELGE_NO üretimi (G- Numaratörler: e-Alış #1..#4 -> TUR 14..17, e-Satış #1..#4 -> TUR 18..21; 16 hane; öne 0 konduysa ilk hane fiş dizayn tipi)
      IF @NEED_BELGE = 1
      BEGIN
        DECLARE @ARB_EBELGE_TUR INT = 14 + @LEG_TIP * 4 + ISNULL(@FIS_DIZAYN_TIPI, 0);
        DECLARE @ARB_EBELGE_BASE INT = 14 + @LEG_TIP * 4;
        DECLARE @BELGE_TUR INT = @ARB_EBELGE_TUR;
        DECLARE @BELGE_YAZICI_ID INT = NULL;
        IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @ARB_EBELGE_TUR)
          BEGIN
            IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @ARB_EBELGE_BASE)
              SET @BELGE_TUR = @ARB_EBELGE_BASE;
            ELSE IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR BETWEEN (14 + @LEG_TIP * 4) AND (17 + @LEG_TIP * 4))
              SELECT TOP 1 @BELGE_TUR = TUR FROM TODVZ_NUMERATOR WHERE TUR BETWEEN (14 + @LEG_TIP * 4) AND (17 + @LEG_TIP * 4) ORDER BY TUR ASC;
            ELSE
              SET @BELGE_TUR = CASE @LEG_TIP WHEN 0 THEN 8 ELSE 9 END;
          END;
        END;

        IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
        BEGIN
          BEGIN TRY
            EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @BELGE_TUR, @OUT_BELGE OUTPUT, @BELGE_YAZICI_ID, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
          END TRY
          BEGIN CATCH
          END CATCH;

          IF (@OUT_BELGE IS NULL OR LEN(LTRIM(RTRIM(@OUT_BELGE))) = 0) AND @BELGE_TUR NOT IN (8, 9)
          BEGIN
            DECLARE @STD_BELGE_TUR INT = CASE @LEG_TIP WHEN 0 THEN 8 ELSE 9 END;
            BEGIN TRY
              EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @STD_BELGE_TUR, @OUT_BELGE OUTPUT, @BELGE_YAZICI_ID, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;
          END;
        END;

        IF @OUT_BELGE IS NOT NULL AND LEN(LTRIM(RTRIM(@OUT_BELGE))) > 0 AND @ONUNE_SIFIR_KOY = 1
        BEGIN
          SET @OUT_BELGE = LTRIM(RTRIM(@OUT_BELGE));
          DECLARE @AB_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@ONEK, '')));
          DECLARE @AB_NUM VARCHAR(50) = CASE
            WHEN LEN(@AB_ONEK) > 0 AND LEFT(@OUT_BELGE, LEN(@AB_ONEK)) = @AB_ONEK
              THEN SUBSTRING(@OUT_BELGE, LEN(@AB_ONEK) + 1, 50)
            ELSE @OUT_BELGE
          END;
          IF LEN(@AB_NUM) > 1 AND LEFT(@AB_NUM, 1) = '0'
          BEGIN
            SET @AB_NUM = CAST(ISNULL(@FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@AB_NUM, 2, 50);
            SET @OUT_BELGE = LEFT(@AB_ONEK + @AB_NUM, 50);
          END;
        END;

        IF @OUT_BELGE IS NULL OR LEN(LTRIM(RTRIM(@OUT_BELGE))) = 0
        BEGIN
          DECLARE @LAST_BELGE VARCHAR(50) = NULL;
          SELECT TOP 1 @LAST_BELGE = BELGE_NO
          FROM TODVZ_FIS
          WHERE TIP = @LEG_TIP AND BELGE_NO IS NOT NULL AND LEN(LTRIM(RTRIM(BELGE_NO))) > 0
          ORDER BY FIS_ID DESC;

          IF @LAST_BELGE IS NOT NULL AND ISNUMERIC(RIGHT(RTRIM(@LAST_BELGE), 6)) = 1
          BEGIN
            SET @OUT_BELGE = LEFT(RTRIM(@LAST_BELGE), LEN(RTRIM(@LAST_BELGE)) - 6) +
              RIGHT('000000' + CAST(ISNULL(TRY_CAST(RIGHT(RTRIM(@LAST_BELGE), 6) AS INT), 0) + 1 AS VARCHAR(10)), 6);
          END
          ELSE
          BEGIN
            SET @OUT_BELGE = CASE @LEG_TIP WHEN 0 THEN 'EDA' ELSE 'EDS' END +
              RIGHT('0000000000000' + CAST(ISNULL((SELECT MAX(FIS_ID) FROM TODVZ_FIS), 0) + 1 AS VARCHAR(10)), 13);
          END;
        END;

        -- Çakışma kontrolü (TODVZ_FIS ve TODVZ_FIS_ARBITRAJ)
        DECLARE @B_RETRY INT = 0;
        WHILE @B_RETRY < 200 AND @OUT_BELGE IS NOT NULL AND (
          EXISTS(SELECT 1 FROM TODVZ_FIS WHERE BELGE_NO = @OUT_BELGE)
          OR EXISTS(SELECT 1 FROM TODVZ_FIS_ARBITRAJ WHERE BELGE_NO = @OUT_BELGE)
        )
        BEGIN
          SET @B_RETRY = @B_RETRY + 1;
          DECLARE @PREV_B VARCHAR(50) = @OUT_BELGE;
          IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
          BEGIN
            SET @OUT_BELGE = NULL;
            BEGIN TRY
              EXEC @DONUS_KODU = SODVZ_NUMERATOR_URET @BELGE_TUR, @OUT_BELGE OUTPUT, @BELGE_YAZICI_ID, 1, @ONEK OUTPUT, @ONUNE_SIFIR_KOY OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;
            IF @OUT_BELGE IS NOT NULL AND LEN(LTRIM(RTRIM(@OUT_BELGE))) > 0 AND @ONUNE_SIFIR_KOY = 1
            BEGIN
              SET @OUT_BELGE = LTRIM(RTRIM(@OUT_BELGE));
              DECLARE @ABR_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@ONEK, '')));
              DECLARE @ABR_NUM VARCHAR(50) = CASE
                WHEN LEN(@ABR_ONEK) > 0 AND LEFT(@OUT_BELGE, LEN(@ABR_ONEK)) = @ABR_ONEK
                  THEN SUBSTRING(@OUT_BELGE, LEN(@ABR_ONEK) + 1, 50)
                ELSE @OUT_BELGE
              END;
              IF LEN(@ABR_NUM) > 1 AND LEFT(@ABR_NUM, 1) = '0'
              BEGIN
                SET @ABR_NUM = CAST(ISNULL(@FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@ABR_NUM, 2, 50);
                SET @OUT_BELGE = LEFT(@ABR_ONEK + @ABR_NUM, 50);
              END;
            END;
          END;
          IF @OUT_BELGE IS NULL OR LEN(LTRIM(RTRIM(@OUT_BELGE))) = 0 OR @OUT_BELGE = @PREV_B
          BEGIN
            DECLARE @BD VARCHAR(30) = '', @BP VARCHAR(30) = '', @BI INT = 1;
            WHILE @BI <= LEN(RTRIM(@PREV_B))
            BEGIN
              DECLARE @BC CHAR(1) = SUBSTRING(RTRIM(@PREV_B), @BI, 1);
              IF @BC LIKE '[0-9]' SET @BD = @BD + @BC;
              ELSE IF LEN(@BD) = 0 SET @BP = @BP + @BC;
              SET @BI = @BI + 1;
            END;
            DECLARE @BDLEN INT = CASE WHEN LEN(@BD) > 0 THEN LEN(@BD) ELSE 13 END;
            DECLARE @BSTR VARCHAR(30) = CAST(ISNULL(TRY_CAST(@BD AS BIGINT), 0) + 1 AS VARCHAR(30));
            IF LEN(@BSTR) < @BDLEN SET @BSTR = REPLICATE('0', @BDLEN - LEN(@BSTR)) + @BSTR;
            SET @OUT_BELGE = LEFT(ISNULL(@BP, '') + @BSTR, 50);
          END;
        END;
      END;

      SELECT LTRIM(RTRIM(ISNULL(@OUT_SERI, ''))) AS seriNo, LTRIM(RTRIM(ISNULL(@OUT_BELGE, ''))) AS belgeNo;
    `);
        const row = res.recordset?.[0] || {};
        return {
            seriNo: String(row.seriNo || "").trim(),
            belgeNo: String(row.belgeNo || "").trim(),
        };
    }
    /**
     * Save or Update Döviz Fişi via Stored Procedure SODVZ_FIS_KAYDET
     */
    static async saveViaProcedure(dto, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        await DovizFisSqlRepository.ensureTablesAndProceduresExist(pool);
        const isUpdate = dto.fisId !== undefined && dto.fisId !== null && Number(dto.fisId) > 0;
        const targetFisId = isUpdate ? Number(dto.fisId) : null;
        const tip = dto.tip === 1 ? 1 : 0; // 0: Alış, 1: Satış
        // İstatistik Kodu ve Fiş Tipi Uyumluluk Doğrulaması
        let resolvedIstatistikId = dto.istatistikId ? Number(dto.istatistikId) : null;
        if (resolvedIstatistikId || (dto.istatistikKodu && dto.istatistikKodu.trim())) {
            const istCheckReq = pool.request();
            let istCheckQuery = "SELECT TOP 1 ISTATISTIK_ID, KOD, FIS_TIPI FROM TODVZ_ISTATISTIK WHERE ";
            if (resolvedIstatistikId) {
                istCheckReq.input("chkIstId", sql.Int, resolvedIstatistikId);
                istCheckQuery += "ISTATISTIK_ID = @chkIstId";
            }
            else {
                istCheckReq.input("chkIstKod", sql.VarChar(50), dto.istatistikKodu.trim());
                istCheckQuery += "KOD = @chkIstKod";
            }
            const istResult = await istCheckReq.query(istCheckQuery);
            if (istResult.recordset.length === 0) {
                throw ApiError.badRequest(`Tanımsız istatistik kodu: "${dto.istatistikKodu || resolvedIstatistikId}" veritabanında bulunamadı.`);
            }
            const istRecord = istResult.recordset[0];
            dto.istatistikId = istRecord.ISTATISTIK_ID;
            dto.istatistikKodu = istRecord.KOD;
            const istFisTipi = Number(istRecord.FIS_TIPI ?? 0);
            if (tip === 0 && istFisTipi !== 0 && istFisTipi !== 2) {
                throw ApiError.badRequest(`Alış fişinde sadece Alış (0) veya Alış-Satış (2) istatistik kodları kullanılabilir. Girilen "${istRecord.KOD}" kodu Satış fişine aittir.`);
            }
            if (tip === 1 && istFisTipi !== 1 && istFisTipi !== 2) {
                throw ApiError.badRequest(`Satış fişinde sadece Satış (1) veya Alış-Satış (2) istatistik kodları kullanılabilir. Girilen "${istRecord.KOD}" kodu Alış fişine aittir.`);
            }
        }
        else {
            throw ApiError.badRequest("Fişte istatistik kodu zorunludur. Lütfen geçerli bir istatistik kodu seçiniz.");
        }
        const parseDate = (d) => {
            if (!d)
                return new Date();
            if (d instanceof Date) {
                if (isNaN(d.getTime()))
                    return new Date();
                const y = d.getFullYear();
                if (y <= 1900 || y > 9999)
                    return new Date();
                return d;
            }
            const str = String(d).trim();
            if (!str ||
                str === "null" ||
                str === "undefined" ||
                str === "NaN" ||
                str === "0" ||
                str === "0000-00-00" ||
                str.startsWith("0001-01-01") ||
                str.startsWith("1899-12-30") ||
                str.startsWith("1900-01-01")) {
                return new Date();
            }
            // Check Turkish DD.MM.YYYY format
            if (/^\d{1,2}\.\d{1,2}\.\d{4}/.test(str)) {
                const parts = str.split(/[. :]/);
                const day = parseInt(parts[0], 10);
                const month = parseInt(parts[1], 10) - 1;
                const year = parseInt(parts[2], 10);
                const hours = parts[3] ? parseInt(parts[3], 10) : 0;
                const mins = parts[4] ? parseInt(parts[4], 10) : 0;
                const secs = parts[5] ? parseInt(parts[5], 10) : 0;
                const dt = new Date(year, month, day, hours, mins, secs);
                if (!isNaN(dt.getTime()) && year > 1900 && year <= 9999)
                    return dt;
            }
            const dt = new Date(str);
            if (isNaN(dt.getTime()))
                return new Date();
            const y = dt.getFullYear();
            if (y <= 1900 || y > 9999)
                return new Date();
            return dt;
        };
        const safeDate = (val) => {
            if (!val)
                return null;
            if (val instanceof Date) {
                if (isNaN(val.getTime()))
                    return null;
                const y = val.getFullYear();
                if (y <= 1900 || y > 9999)
                    return null;
                return val;
            }
            const str = String(val).trim();
            if (!str ||
                str === "null" ||
                str === "undefined" ||
                str === "NaN" ||
                str === "0" ||
                str === "0000-00-00" ||
                str.startsWith("0001-01-01") ||
                str.startsWith("1899-12-30") ||
                str.startsWith("1900-01-01")) {
                return null;
            }
            // Check Turkish DD.MM.YYYY format
            if (/^\d{1,2}\.\d{1,2}\.\d{4}/.test(str)) {
                const parts = str.split(/[. :]/);
                const day = parseInt(parts[0], 10);
                const month = parseInt(parts[1], 10) - 1;
                const year = parseInt(parts[2], 10);
                const hours = parts[3] ? parseInt(parts[3], 10) : 0;
                const mins = parts[4] ? parseInt(parts[4], 10) : 0;
                const secs = parts[5] ? parseInt(parts[5], 10) : 0;
                const dt = new Date(year, month, day, hours, mins, secs);
                if (!isNaN(dt.getTime()) && year > 1900 && year <= 9999)
                    return dt;
            }
            const dt = new Date(str);
            if (isNaN(dt.getTime()))
                return null;
            const y = dt.getFullYear();
            if (y <= 1900 || y > 9999)
                return null;
            return dt;
        };
        const parsedTarih = parseDate(dto.tarih);
        let parsedZaman = new Date(parsedTarih);
        if (dto.zaman) {
            const zamanStr = String(dto.zaman).trim();
            const saatParcalari = zamanStr.split(":");
            if (saatParcalari.length >= 2 && saatParcalari.length <= 3 && saatParcalari.every((x) => /^\d{1,2}$/.test(x))) {
                parsedZaman.setHours(parseInt(saatParcalari[0], 10), parseInt(saatParcalari[1], 10), saatParcalari[2] ? parseInt(saatParcalari[2], 10) : 0, 0);
            }
            else {
                const zDate = safeDate(dto.zaman);
                if (zDate)
                    parsedZaman = zDate;
            }
        }
        const currentYear = parsedTarih.getFullYear();
        // User provided sequential numbers or leave empty for stored procedure auto-generation
        let seriNo = (dto.seriNo || "").trim();
        let belgeNo = (dto.belgeNo || "").trim();
        // Pre-fetch para map from DB to ensure any missing or code-only paraId is accurately resolved
        const paraMap = new Map();
        try {
            const paraRes = await pool.request().query("SELECT PARA_ID, KOD FROM [dbo].[TODVZ_PARA] WITH (NOLOCK)");
            if (paraRes.recordset) {
                for (const p of paraRes.recordset) {
                    if (p.KOD)
                        paraMap.set(String(p.KOD).trim().toUpperCase(), Number(p.PARA_ID));
                }
            }
        }
        catch {
            // ignore
        }
        let defaultParaId = 1;
        if (paraMap.size > 0) {
            const firstVal = paraMap.values().next().value;
            if (firstVal && Number(firstVal) > 0)
                defaultParaId = Number(firstVal);
        }
        // Helper: Safely resolve positive integer ID or null (never pass 0 or negative ID into foreign key parameters)
        const toValidId = (v) => {
            if (v === undefined || v === null || v === "")
                return null;
            const n = typeof v === "number" ? v : parseInt(String(v), 10);
            return (!isNaN(n) && n > 0) ? n : null;
        };
        const parseSafeDecimal = (val, defaultVal = 0) => {
            if (val === undefined || val === null || val === "")
                return defaultVal;
            if (typeof val === "number")
                return isNaN(val) ? defaultVal : val;
            let s = String(val).trim();
            if (s.includes(",") && s.includes(".")) {
                if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
                    s = s.replace(/\./g, "").replace(",", ".");
                }
                else {
                    s = s.replace(/,/g, "");
                }
            }
            else if (s.includes(",")) {
                s = s.replace(",", ".");
            }
            const parsed = parseFloat(s);
            return isNaN(parsed) ? defaultVal : parsed;
        };
        // Calculate totals from items - ALWAYS 0-indexed satirNo for SODVZ_FIS_KAYDET temp table
        let toplamTutar = 0;
        const rawSatirlar = (Array.isArray(dto.satirlar) && dto.satirlar.length > 0) ? dto.satirlar : [
            {
                satirNo: 0,
                paraId: defaultParaId,
                miktar: 0,
                kur: 1.0,
                tutar: 0,
            }
        ];
        const items = rawSatirlar.map((s, idx) => {
            let pId = Number(s.paraId);
            if ((!pId || pId <= 0) && s.paraKodu) {
                pId = paraMap.get(String(s.paraKodu).trim().toUpperCase()) || 0;
            }
            if (!pId || pId <= 0) {
                pId = defaultParaId;
            }
            const miktar = parseSafeDecimal(s.miktar, 0);
            const kur = parseSafeDecimal(s.kur, 1.0);
            const tutarVal = parseSafeDecimal(s.tutar, 0);
            const tutar = tutarVal > 0 ? tutarVal : (miktar * kur);
            toplamTutar += tutar;
            const satirNo = idx; // In SODVZ_FIS_KAYDET, SATIR_NO must always be 0-based for #TODVZ_ISKELE_FIS_SATIRI
            let bmvOrani = parseFloat(parseSafeDecimal(s.bmvOrani, 0).toFixed(4));
            let bmv = parseFloat(parseSafeDecimal(s.bmv, 0).toFixed(2));
            const iscilik = parseSafeDecimal(s.iscilik, 0);
            const giseKuruVal = parseSafeDecimal(s.giseKuru, 0);
            const giseKuru = giseKuruVal > 0 ? giseKuruVal : kur;
            const komisyonOrani = parseSafeDecimal(s.komisyonOrani, 0);
            const komisyon = parseFloat(parseSafeDecimal(s.komisyon, 0).toFixed(2));
            let kmvOrani = parseFloat(parseSafeDecimal(s.kmvOrani, 0).toFixed(4));
            let kmv = parseFloat(parseSafeDecimal(s.kmv, 0).toFixed(2));
            const kdvOrani = parseSafeDecimal(s.kdvOrani, 0);
            const kdv = parseFloat(parseSafeDecimal(s.kdv, 0).toFixed(2));
            // ALIŞ fişinde (tip === 0) KMV ve BMV YOKTUR! Sadece komisyon vardır!
            if (tip === 0) {
                bmvOrani = 0;
                bmv = 0;
                kmvOrani = 0;
                kmv = 0;
            }
            return {
                satirNo,
                paraId: pId,
                paraKodu: s.paraKodu || "",
                paraAdi: s.paraAdi || "",
                miktar,
                kur,
                iscilik,
                giseKuru,
                tutar,
                komisyonOrani,
                komisyon,
                bmvOrani,
                bmv,
                kmvOrani,
                kmv,
                kdvOrani,
                kdv,
                bankaHesabiId: toValidId(s.bankaHesabiId),
                seriNo: s.seriNo || null,
                belgeNo: s.belgeNo || null,
                ettn: s.ettn || null,
            };
        });
        const bsmvTotal = tip === 0 ? 0 : items.reduce((acc, r) => acc + (r.bmv || 0), 0);
        const kmvTotal = tip === 0 ? 0 : items.reduce((acc, r) => acc + (r.kmv || 0), 0);
        const komTotal = items.reduce((acc, r) => acc + (r.komisyon || 0), 0);
        // KMV şekli istekte yoksa firma tanımından (ekranlar gibi; boşsa 3 - kurdan hariç). İstekte yokken fişe 0 yazılıyordu ve sağlayıcının
        // e-Döviz görünümü "kura dahil" fişte de ödenecek tutara KMV ekliyordu (bkz. utils/kmv.utils.ts).
        let kmvMode = gecerliKmvSekli(dto.kmvUygulamaSekli) || 3;
        if (!gecerliKmvSekli(dto.kmvUygulamaSekli)) {
            try {
                const t = await pool.request().query(`IF COL_LENGTH('dbo.TODVZ_TANIM', 'KMV_UYGULAMA_SEKLI') IS NULL SELECT CAST(NULL AS INT) AS M
          ELSE EXEC('SELECT TOP 1 KMV_UYGULAMA_SEKLI AS M FROM [dbo].[TODVZ_TANIM] WITH (NOLOCK)')`);
                kmvMode = gecerliKmvSekli(t.recordset?.[0]?.M) || 3;
            }
            catch (e) {
                logger.warn(`Döviz fişi: firma KMV uygulama şekli okunamadı, kurdan hariç sayıldı. ${e?.message || e}`);
            }
        }
        const effectiveKmvTotal = (tip === 1 && kmvMode === 3) ? kmvTotal : 0;
        const totalMasraf = tip === 0 ? komTotal : (bsmvTotal + effectiveKmvTotal + komTotal);
        const calculatedOdeme = tip === 1 ? (toplamTutar + totalMasraf) : (toplamTutar - totalMasraf);
        const finalToplamTutar = parseSafeDecimal(dto.toplamTutar, toplamTutar);
        const hasBankaSplit = Boolean(toValidId(dto.bankaHesabiId));
        const rawOdeme = parseSafeDecimal(dto.odemeTutari, -1);
        const finalOdemeTutari = hasBankaSplit
            ? (rawOdeme >= 0 ? rawOdeme : calculatedOdeme)
            : (rawOdeme > 0 ? rawOdeme : calculatedOdeme);
        const yuvarlama = parseSafeDecimal(dto.yuvarlama, 0);
        const rawUnvan = (dto.unvan || "").trim();
        const isIsimBeyanEdilmemis = !rawUnvan ||
            rawUnvan.toLocaleUpperCase('tr-TR') === "İSİM BEYAN EDİLMEMİŞTİR" ||
            rawUnvan.toLocaleUpperCase('tr-TR') === "ISIM BEYAN EDILMEMISTIR" ||
            rawUnvan.toLowerCase() === "isim beyan edilmemiştir";
        const unvan = isIsimBeyanEdilmemis ? "İSİM BEYAN EDİLMEMİŞTİR" : rawUnvan;
        const gelisNedeni = (dto.gelisNedeni || "").trim();
        const kurTuru = dto.kurTuru ?? 0;
        const istatistikId = dto.istatistikId || (tip === 1 ? 10285 : 9249);
        const kullaniciId = Number(dto.kullaniciId) || 1;
        const vezneId = (dto.vezneId && Number(dto.vezneId) > 0) ? Number(dto.vezneId) : kullaniciId;
        const guid = (dto.guid && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(dto.guid)) ? dto.guid : crypto.randomUUID();
        // Check if SODVZ_FIS_KAYDET exists in the DB
        const procCheck = await pool.request().query(`
      SELECT 1 FROM sys.procedures WHERE name = 'SODVZ_FIS_KAYDET'
    `);
        const hasProcedure = (procCheck.recordset?.length || 0) > 0;
        let savedFisId = targetFisId || 0;
        if (!dto.tarih) {
            throw ApiError.badRequest("Lütfen işlem tarihini belirtiniz.");
        }
        if (!items || items.length === 0) {
            throw ApiError.badRequest("Fiş kaydı için en az bir geçerli döviz satırı girilmelidir.");
        }
        for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (!it.paraId || it.paraId <= 0) {
                throw ApiError.badRequest(`${i + 1}. satırda döviz cinsi seçilmemiştir. Lütfen para birimini seçiniz.`);
            }
            if (it.miktar <= 0) {
                throw ApiError.badRequest(`${i + 1}. satırda miktar 0 veya negatif olamaz. Lütfen geçerli bir miktar giriniz.`);
            }
            if (it.kur <= 0) {
                throw ApiError.badRequest(`${i + 1}. satırda kur 0 veya negatif olamaz. Lütfen geçerli bir kur oranı giriniz.`);
            }
        }
        if (!hasProcedure) {
            throw ApiError.badRequest("Veritabanında SODVZ_FIS_KAYDET stored procedure bulunamadı. Kayıt işlemi sadece stored procedure üzerinden yapılmalıdır.");
        }
        // Execute strictly via Stored Procedure SODVZ_FIS_KAYDET
        try {
            const procReq = pool.request();
            const userRawSeriNo = (dto.seriNo && dto.seriNo.trim()) ? dto.seriNo.trim().slice(0, 20) : null;
            const userRawBelgeNo = (dto.belgeNo && dto.belgeNo.trim()) ? dto.belgeNo.trim().slice(0, 50) : null;
            const userRawGelisNedeni = (dto.gelisNedeni && dto.gelisNedeni.trim()) ? dto.gelisNedeni.trim().slice(0, 100) : null;
            const userRawVkn = (dto.vergiKimlikNo && dto.vergiKimlikNo.trim()) ? dto.vergiKimlikNo.trim().slice(0, 20) : null;
            const userRawAdres = (dto.adres && dto.adres.trim()) ? dto.adres.trim().slice(0, 250) : null;
            const cleanSeriNo = userRawSeriNo;
            const cleanBelgeNo = userRawBelgeNo;
            const cleanUnvan = unvan.slice(0, 200);
            const cleanGelisNedeni = userRawGelisNedeni;
            const cleanVkn = userRawVkn || "11111111111";
            const cleanAdres = userRawAdres || "-";
            const cleanKisilikTipi = isIsimBeyanEdilmemis ? 0 : (dto.kisilikTipi || 0);
            const cleanTel = (dto.telefonNo || "").trim().slice(0, 30) || null;
            const cleanPasaport = (dto.pasaportNo || "").trim().slice(0, 30) || null;
            const cleanBaba = (dto.babaAdi || "").trim().slice(0, 50) || null;
            const cleanAnne = (dto.anneAdi || "").trim().slice(0, 50) || null;
            const cleanDogumYeri = (dto.dogumYeri || "").trim().slice(0, 100) || null;
            const cleanKimlikSeriNo = (dto.kimlikSeriNo || "").trim().slice(0, 30) || null;
            const cleanVekilAdi = (dto.vekilAdi || "").trim().slice(0, 50) || null;
            const cleanVekilKimlik = (dto.vekilKimlikNo || "").trim().slice(0, 20) || null;
            const cleanEposta = (dto.eposta || "").trim().slice(0, 100) || null;
            const cleanGmBeyannameNo = (dto.gmBeyannameNo || "").trim().slice(0, 30) || null;
            const cleanGmDovizSayi = (dto.gmDovizSayi || "").trim().slice(0, 30) || null;
            const cleanGmTeyitSayi = (dto.gmTeyitSayi || "").trim().slice(0, 30) || null;
            const cleanGmFaturaNo = (dto.gmFaturaNo || "").trim().slice(0, 30) || null;
            const cleanDernekAmaci = (dto.dernekAmaci || "").trim().slice(0, 200) || null;
            const cleanPostaKutusu = (dto.eFaturaPostaKutusu || "").trim().slice(0, 100) || null;
            // Header / Procedure Input Parameters
            procReq.input("FIS_ID_IN", sql.Int, targetFisId || null);
            procReq.input("VEZNE_ID", sql.Int, vezneId);
            procReq.input("TIP", sql.TinyInt, tip);
            procReq.input("TARIH", sql.DateTime, parsedTarih);
            procReq.input("ZAMAN", sql.DateTime, parsedZaman);
            procReq.input("SERI_NO_IN", sql.VarChar(20), cleanSeriNo);
            procReq.input("MUKERRER_ONAYLI_IN", sql.Bit, Boolean(dto.mukerrerOnayli) ? 1 : 0);
            procReq.input("BELGE_NO_IN", sql.VarChar(50), cleanBelgeNo);
            procReq.input("GELIS_NEDENI", sql.VarChar(100), cleanGelisNedeni);
            procReq.input("KUR_TURU", sql.TinyInt, kurTuru);
            procReq.input("ISTATISTIK_ID", sql.Int, istatistikId);
            procReq.input("CARI_KART_ID", sql.Int, toValidId(dto.cariKartId));
            procReq.input("UNVAN", sql.VarChar(200), cleanUnvan);
            procReq.input("KISILIK_TIPI", sql.TinyInt, cleanKisilikTipi);
            procReq.input("USER_RAW_SERI_NO", sql.VarChar(20), userRawSeriNo);
            procReq.input("USER_RAW_BELGE_NO", sql.VarChar(50), userRawBelgeNo);
            procReq.input("USER_RAW_GELIS_NEDENI", sql.VarChar(100), userRawGelisNedeni);
            procReq.input("USER_RAW_VKN", sql.VarChar(20), userRawVkn);
            procReq.input("USER_RAW_ADRES", sql.VarChar(250), userRawAdres);
            procReq.input("UYRUK_ID", sql.Int, toValidId(dto.uyrukId));
            procReq.input("ULKE_ID", sql.Int, toValidId(dto.ulkeId));
            procReq.input("PASAPORT_NO", sql.VarChar(30), cleanPasaport);
            procReq.input("HUKUKI_YAPI_ID", sql.Int, toValidId(dto.hukukiYapiId));
            procReq.input("VERGI_DAIRESI_ID", sql.Int, toValidId(dto.vergiDairesiId));
            procReq.input("VERGI_KIMLIK_NO", sql.VarChar(20), cleanVkn);
            procReq.input("BABA_ADI", sql.VarChar(50), cleanBaba);
            procReq.input("ADRES", sql.VarChar(250), cleanAdres);
            procReq.input("ILCE_ID", sql.Int, toValidId(dto.ilceId));
            procReq.input("POSTA_KODU_ID", sql.Int, toValidId(dto.postaKoduId));
            procReq.input("IL_ID", sql.Int, toValidId(dto.ilId));
            procReq.input("VEKIL_TURU", sql.TinyInt, dto.vekilTuru || 0);
            procReq.input("VEKIL_KISILIK_TIPI", sql.TinyInt, dto.vekilKisilikTipi || 0);
            procReq.input("VEKIL_ADI", sql.VarChar(50), cleanVekilAdi);
            procReq.input("VEKIL_KIMLIK_NO", sql.VarChar(20), cleanVekilKimlik);
            procReq.input("TOPLAM_TUTAR", sql.Decimal(18, 4), finalToplamTutar);
            procReq.input("YUVARLAMA", sql.Decimal(18, 4), yuvarlama);
            procReq.input("ODEME_TUTARI", sql.Decimal(18, 4), finalOdemeTutari);
            procReq.input("BANKA_HESABI_ID", sql.Int, toValidId(dto.bankaHesabiId));
            // Fişe görünümün okuduğu kodlamayla yazılır (kura dahil → 1); ayrıntı utils/kmv.utils.ts
            procReq.input("KMV_UYGULAMA_SEKLI", sql.TinyInt, fisKmvKodu(kmvMode));
            procReq.input("EPOSTA", sql.VarChar(100), cleanEposta);
            procReq.input("MERKEZ_USD_KURU", sql.Decimal(18, 6), parseSafeDecimal(dto.merkezUsdKuru, 1.0));
            procReq.input("GISE_USD_KURU", sql.Decimal(18, 6), parseSafeDecimal(dto.giseUsdKuru, 1.0));
            procReq.input("GM_BEYANNAME_TARIH", sql.DateTime, safeDate(dto.gmBeyannameTarih));
            procReq.input("GM_BEYANNAME_NO", sql.VarChar(30), cleanGmBeyannameNo);
            procReq.input("GM_DOVIZ_TARIH", sql.DateTime, safeDate(dto.gmDovizTarih));
            procReq.input("GM_DOVIZ_SAYI", sql.VarChar(30), cleanGmDovizSayi);
            procReq.input("GM_TEYIT_TARIH", sql.DateTime, safeDate(dto.gmTeyitTarih));
            procReq.input("GM_TEYIT_SAYI", sql.VarChar(30), cleanGmTeyitSayi);
            procReq.input("GM_FATURA_NO", sql.VarChar(30), cleanGmFaturaNo);
            procReq.input("ARBITRAJ_ID", sql.Int, toValidId(dto.arbitrajId));
            procReq.input("IS_ARBITRAJ", sql.Bit, dto.isArbitraj || (dto.gelisNedeni && dto.gelisNedeni.toLowerCase().includes("arbitraj")) ? 1 : 0);
            procReq.input("TELEFON_NO", sql.VarChar(30), cleanTel);
            procReq.input("CINSIYET", sql.VarChar(20), (dto.cinsiyet || "").trim().slice(0, 20) || null);
            procReq.input("MESLEK_UNVANI", sql.VarChar(100), (dto.meslekUnvani || "").trim().slice(0, 100) || null);
            procReq.input("CALISTIGI_KURUM", sql.VarChar(150), (dto.calistigiKurum || "").trim().slice(0, 150) || null);
            procReq.input("MESLEK_ID", sql.Int, toValidId(dto.meslekId));
            procReq.input("CLEAN_BANKA_ACIKLAMA", sql.VarChar(250), dto.bankaAciklama ? dto.bankaAciklama.trim().slice(0, 250) : null);
            procReq.input("DOGUM_TARIHI", sql.DateTime, safeDate(dto.dogumTarihi));
            procReq.input("DOGUM_YERI", sql.VarChar(100), cleanDogumYeri);
            procReq.input("KIMLIK_SERI_NO", sql.VarChar(30), cleanKimlikSeriNo);
            procReq.input("ANNE_ADI", sql.VarChar(50), cleanAnne);
            procReq.input("IPTAL", sql.Bit, dto.iptal ? 1 : 0);
            procReq.input("IPTAL_TARIHI", sql.DateTime, safeDate(dto.iptalTarihi));
            procReq.input("MASAK_LISTESINDE_VAR", sql.Bit, dto.masakListesindeVar ? 1 : 0);
            procReq.input("SUPHELI_ISLEMLER_YETKILI_ID", sql.Int, toValidId(dto.supheliIslemlerYetkiliId));
            procReq.input("YUVARLAMA_ARALIGI", sql.Decimal(18, 4), parseSafeDecimal(dto.yuvarlamaAraligi, 0));
            procReq.input("YUVARLAMA_ESIGI", sql.Decimal(18, 4), parseSafeDecimal(dto.yuvarlamaEsigi, 0));
            procReq.input("E_FATURA_POSTA_KUTUSU", sql.VarChar(100), cleanPostaKutusu);
            procReq.input("BELGE_TURU", sql.TinyInt, dto.belgeTuru || 0);
            procReq.input("KIMLIK_GECERLILIK_TARIHI", sql.DateTime, safeDate(dto.kimlikGecerlilikTarihi));
            procReq.input("KIMLIK_BELGE_TURU", sql.TinyInt, dto.kimlikBelgeTuru || 0);
            procReq.input("SIRKET_TURU", sql.TinyInt, dto.sirketTuru || 0);
            procReq.input("DERNEK_AMACI", sql.VarChar(200), cleanDernekAmaci);
            procReq.input("YETKILI_KISI_ID", sql.Int, toValidId(dto.yetkiliKisiId));
            procReq.input("CLEAN_YETKILI_KISI", sql.VarChar(100), (dto.yetkiliKisi || "").trim().slice(0, 100) || null);
            procReq.input("CLEAN_KIMLIK_KAYNAGI", sql.VarChar(100), (dto.kimlikKaynagi || "").trim().slice(0, 100) || null);
            procReq.input("CLEAN_DERNEK_AMACI", sql.VarChar(100), cleanDernekAmaci);
            procReq.input("SIRKET_TURU_VAL", sql.TinyInt, (dto.sirketTuru !== undefined && dto.sirketTuru !== null) ? Number(dto.sirketTuru) : null);
            procReq.input("CLEAN_POSTA_KODU", sql.VarChar(20), (dto.postaKodu || "").trim().slice(0, 20) || null);
            procReq.input("CLEAN_ILCE", sql.VarChar(100), (dto.ilce || "").trim().slice(0, 100) || null);
            procReq.input("CLEAN_IL", sql.VarChar(100), (dto.il || "").trim().slice(0, 100) || null);
            procReq.input("KULLANICI_ID", sql.Int, kullaniciId);
            procReq.input("YAZICI_ID", sql.Int, toValidId(dto.yaziciId));
            procReq.input("IN_GUID", sql.UniqueIdentifier, guid);
            procReq.input("DEGISIKLIK_TAKIP_VAR", sql.Bit, dto.degisiklikTakipVar ? 1 : 0);
            procReq.input("ROW_COUNT", sql.Int, items.length > 0 ? items.length : 1);
            let belgeBuffer = null;
            if (dto.kimlikBelgeData) {
                const m = dto.kimlikBelgeData.match(/^data:([^;]+);base64,(.+)$/);
                if (m) {
                    belgeBuffer = Buffer.from(m[2], "base64");
                }
                else {
                    belgeBuffer = Buffer.from(dto.kimlikBelgeData, "base64");
                }
            }
            procReq.input("KIMLIK_DEGISTIRME_NEDENI", sql.NVarChar(100), dto.kimlikDegistirmeNedeni || null);
            procReq.input("KIMLIK_BELGE_DATA", sql.VarBinary(sql.MAX), belgeBuffer);
            procReq.input("KIMLIK_BELGE_MIME", sql.VarChar(100), dto.kimlikBelgeMime || null);
            procReq.input("KIMLIK_BELGE_DOSYA_ADI", sql.NVarChar(255), dto.kimlikBelgeDosyaAdi || null);
            // Row Parameter definitions
            const rowValuesSql = [];
            items.forEach((item, idx) => {
                const m = item.miktar;
                const k = item.kur;
                const tutar = item.tutar;
                const iscilik = item.iscilik;
                const giseKuru = item.giseKuru;
                const komOrani = item.komisyonOrani;
                const kom = item.komisyon;
                const bmvOrani = item.bmvOrani;
                const bmv = item.bmv;
                const kmvOrani = item.kmvOrani;
                const kmv = item.kmv;
                const kdvOrani = item.kdvOrani;
                const kdv = item.kdv;
                const pId = item.paraId || defaultParaId;
                const bankaId = item.bankaHesabiId;
                const satirSeri = (item.seriNo || "").slice(0, 20);
                const satirBelge = (item.belgeNo || "").slice(0, 50);
                const satirEttn = (item.ettn && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(item.ettn)) ? item.ettn : null;
                rowValuesSql.push(`(
          @IN_GUID,
          ${idx},
          ${m.toFixed(4)},
          ${pId},
          ${k.toFixed(6)},
          ${iscilik.toFixed(4)},
          ${giseKuru.toFixed(6)},
          ${tutar.toFixed(4)},
          ${komOrani.toFixed(4)},
          ${kom.toFixed(4)},
          ${bmvOrani.toFixed(4)},
          ${bmv.toFixed(4)},
          ${kmvOrani.toFixed(4)},
          ${kmv.toFixed(4)},
          ${kdvOrani.toFixed(4)},
          ${kdv.toFixed(4)},
          ${bankaId ? bankaId : "NULL"},
          ${satirSeri ? `'${satirSeri.replace(/'/g, "''")}'` : "NULL"},
          ${satirBelge ? `'${satirBelge.replace(/'/g, "''")}'` : "NULL"},
          ${satirEttn ? `'${satirEttn}'` : "NEWID()"}
        )`);
            });
            // Combined SQL Script Execution: Temporary Table + Dynamic Foreign Key Validation + Stored Procedure Call
            const batchQuery = `
        SET NOCOUNT ON;

        IF OBJECT_ID('tempdb..#TODVZ_ISKELE_FIS_SATIRI') IS NOT NULL
          DROP TABLE #TODVZ_ISKELE_FIS_SATIRI;

        CREATE TABLE #TODVZ_ISKELE_FIS_SATIRI (
          [GUID] UNIQUEIDENTIFIER NOT NULL,
          [SATIR_NO] INT NOT NULL,
          [MIKTAR] DECIMAL(18,4) NOT NULL,
          [PARA_ID] INT NOT NULL,
          [KUR] DECIMAL(18,6) NOT NULL,
          [ISCILIK] DECIMAL(18,4) NOT NULL DEFAULT(0),
          [GISE_KURU] DECIMAL(18,6) NOT NULL DEFAULT(1),
          [TUTAR] DECIMAL(18,4) NOT NULL,
          [KOMISYON_ORANI] DECIMAL(18,4) NOT NULL DEFAULT(0),
          [KOMISYON] DECIMAL(18,4) NOT NULL DEFAULT(0),
          [BMV_ORANI] DECIMAL(18,4) NOT NULL DEFAULT(0),
          [BMV] DECIMAL(18,4) NOT NULL DEFAULT(0),
          [KMV_ORANI] DECIMAL(18,4) NOT NULL DEFAULT(0),
          [KMV] DECIMAL(18,4) NOT NULL DEFAULT(0),
          [KDV_ORANI] DECIMAL(18,4) NOT NULL DEFAULT(0),
          [KDV] DECIMAL(18,4) NOT NULL DEFAULT(0),
          [BANKA_HESABI_ID] INT NULL,
          [SERI_NO] VARCHAR(20) COLLATE database_default NULL,
          [BELGE_NO] VARCHAR(50) COLLATE database_default NULL,
          [ETTN] UNIQUEIDENTIFIER NULL,
          [E_BELGE_DURUMU] TINYINT NULL DEFAULT(0),
          [E_BELGE_HATA_ACIKLAMASI] VARCHAR(250) COLLATE database_default NULL
        );

        INSERT INTO #TODVZ_ISKELE_FIS_SATIRI (
          [GUID], [SATIR_NO], [MIKTAR], [PARA_ID], [KUR], [ISCILIK], [GISE_KURU], [TUTAR],
          [KOMISYON_ORANI], [KOMISYON], [BMV_ORANI], [BMV], [KMV_ORANI], [KMV], [KDV_ORANI], [KDV],
          [BANKA_HESABI_ID], [SERI_NO], [BELGE_NO], [ETTN]
        ) VALUES ${rowValuesSql.join(",\n")};

        DECLARE @P_FIS_ID INT = @FIS_ID_IN;
        DECLARE @P_SERI_NO VARCHAR(20) = @SERI_NO_IN;
        DECLARE @P_BELGE_NO VARCHAR(50) = @BELGE_NO_IN;
        DECLARE @P_YENI_KAYIT BIT = 0;

        -- 1. Cari Kart Doğrulama (Seçili cari yoksa veya geçersizse NULL yapılır)
        DECLARE @EFF_CARI_KART_ID INT = CASE WHEN @CARI_KART_ID > 0 THEN @CARI_KART_ID ELSE NULL END;
        IF @EFF_CARI_KART_ID IS NOT NULL
        BEGIN
          IF OBJECT_ID('TODVZ_CARI_KART') IS NOT NULL
          BEGIN
            IF NOT EXISTS (SELECT 1 FROM TODVZ_CARI_KART WHERE CARI_KART_ID = @EFF_CARI_KART_ID)
              SET @EFF_CARI_KART_ID = NULL;
          END
          ELSE SET @EFF_CARI_KART_ID = NULL;
        END

        -- 2. İstatistik Tanımı Doğrulama
        DECLARE @EFF_ISTATISTIK_ID INT = CASE WHEN @ISTATISTIK_ID > 0 THEN @ISTATISTIK_ID ELSE NULL END;
        IF OBJECT_ID('TODVZ_ISTATISTIK') IS NOT NULL
        BEGIN
          IF @EFF_ISTATISTIK_ID IS NOT NULL AND NOT EXISTS (SELECT 1 FROM TODVZ_ISTATISTIK WHERE ISTATISTIK_ID = @EFF_ISTATISTIK_ID)
            SET @EFF_ISTATISTIK_ID = NULL;

          IF @EFF_ISTATISTIK_ID IS NULL
          BEGIN
            SELECT TOP 1 @EFF_ISTATISTIK_ID = ISTATISTIK_ID
            FROM TODVZ_ISTATISTIK
            ORDER BY CASE WHEN KOD IN ('10285', '9249') THEN 0 ELSE 1 END, ISTATISTIK_ID ASC;

            IF @EFF_ISTATISTIK_ID IS NULL
              SELECT TOP 1 @EFF_ISTATISTIK_ID = ISTATISTIK_ID FROM TODVZ_ISTATISTIK ORDER BY ISTATISTIK_ID ASC;
          END
        END

        -- 3. Vezne Doğrulama (Aktif vezne veya kullanıcının veznesi)
        DECLARE @EFF_VEZNE_ID INT = CASE WHEN @VEZNE_ID > 0 THEN @VEZNE_ID ELSE NULL END;
        IF OBJECT_ID('TODVZ_VEZNE') IS NOT NULL
        BEGIN
          IF @EFF_VEZNE_ID IS NULL OR NOT EXISTS (SELECT 1 FROM TODVZ_VEZNE WHERE VEZNE_ID = @EFF_VEZNE_ID)
          BEGIN
            SELECT TOP 1 @EFF_VEZNE_ID = VEZNE_ID FROM TODVZ_VEZNE ORDER BY VEZNE_ID ASC;
          END
        END
        IF @EFF_VEZNE_ID IS NULL SET @EFF_VEZNE_ID = 1;

        -- 4. Kullanıcı Doğrulama
        DECLARE @EFF_KULLANICI_ID INT = CASE WHEN @KULLANICI_ID > 0 THEN @KULLANICI_ID ELSE NULL END;
        IF OBJECT_ID('TODVZ_KULLANICI') IS NOT NULL
        BEGIN
          IF @EFF_KULLANICI_ID IS NULL OR NOT EXISTS (SELECT 1 FROM TODVZ_KULLANICI WHERE KULLANICI_ID = @EFF_KULLANICI_ID)
          BEGIN
            SELECT TOP 1 @EFF_KULLANICI_ID = KULLANICI_ID FROM TODVZ_KULLANICI ORDER BY KULLANICI_ID ASC;
          END
        END
        IF @EFF_KULLANICI_ID IS NULL SET @EFF_KULLANICI_ID = 1;

        -- 5. Ülke & Uyruk (TODVZ_ULKE)
        DECLARE @EFF_ULKE_ID INT = CASE WHEN @ULKE_ID > 0 THEN @ULKE_ID ELSE NULL END;
        IF @EFF_ULKE_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_ULKE WHERE ULKE_ID = @EFF_ULKE_ID) SET @EFF_ULKE_ID = NULL;
        END

        DECLARE @EFF_UYRUK_ID INT = CASE WHEN @UYRUK_ID > 0 THEN @UYRUK_ID ELSE NULL END;
        IF @EFF_UYRUK_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_ULKE WHERE ULKE_ID = @EFF_UYRUK_ID) SET @EFF_UYRUK_ID = NULL;
        END

        -- 6. İl & İlçe & Posta Kodu (TODVZ_TABLO_MADDESI); il TUR=3, ilçe TUR=2 olmalı (plaka 34 = TAVAS vergi dairesi yazılmasın)
        DECLARE @EFF_IL_ID INT = CASE WHEN @IL_ID > 0 THEN @IL_ID ELSE NULL END;
        IF @EFF_IL_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_TABLO_MADDESI WHERE TABLO_MADDESI_ID = @EFF_IL_ID AND TUR = 3) SET @EFF_IL_ID = NULL;
        END

        DECLARE @EFF_ILCE_ID INT = CASE WHEN @ILCE_ID > 0 THEN @ILCE_ID ELSE NULL END;
        IF @EFF_ILCE_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_TABLO_MADDESI WHERE TABLO_MADDESI_ID = @EFF_ILCE_ID AND TUR = 2) SET @EFF_ILCE_ID = NULL;
        END

        DECLARE @EFF_POSTA_KODU_ID INT = CASE WHEN @POSTA_KODU_ID > 0 THEN @POSTA_KODU_ID ELSE NULL END;
        IF @EFF_POSTA_KODU_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_TABLO_MADDESI WHERE TABLO_MADDESI_ID = @EFF_POSTA_KODU_ID) SET @EFF_POSTA_KODU_ID = NULL;
        END

        -- 7. Vergi Dairesi & Hukuki Yapı & Meslek (TODVZ_TABLO_MADDESI)
        DECLARE @EFF_VERGI_DAIRESI_ID INT = CASE WHEN @VERGI_DAIRESI_ID > 0 THEN @VERGI_DAIRESI_ID ELSE NULL END;
        IF @EFF_VERGI_DAIRESI_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_TABLO_MADDESI WHERE TABLO_MADDESI_ID = @EFF_VERGI_DAIRESI_ID) SET @EFF_VERGI_DAIRESI_ID = NULL;
        END

        DECLARE @EFF_HUKUKI_YAPI_ID INT = CASE WHEN @HUKUKI_YAPI_ID > 0 THEN @HUKUKI_YAPI_ID ELSE NULL END;
        IF @EFF_HUKUKI_YAPI_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_TABLO_MADDESI WHERE TABLO_MADDESI_ID = @EFF_HUKUKI_YAPI_ID) SET @EFF_HUKUKI_YAPI_ID = NULL;
        END

        DECLARE @EFF_MESLEK_ID INT = CASE WHEN @MESLEK_ID > 0 THEN @MESLEK_ID ELSE NULL END;
        IF @EFF_MESLEK_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_TABLO_MADDESI WHERE TABLO_MADDESI_ID = @EFF_MESLEK_ID) SET @EFF_MESLEK_ID = NULL;
        END

        -- 8. Banka Hesabı Doğrulama (TODVZ_CARI_KART)
        DECLARE @EFF_BANKA_HESABI_ID INT = CASE WHEN @BANKA_HESABI_ID > 0 THEN @BANKA_HESABI_ID ELSE NULL END;
        IF @EFF_BANKA_HESABI_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_CARI_KART WHERE CARI_KART_ID = @EFF_BANKA_HESABI_ID) SET @EFF_BANKA_HESABI_ID = NULL;
        END

        -- 9. Arbitraj & Şüpheli & Yazıcı
        DECLARE @EFF_ARBITRAJ_ID INT = CASE WHEN @ARBITRAJ_ID > 0 THEN @ARBITRAJ_ID ELSE NULL END;
        IF @EFF_ARBITRAJ_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_FIS WHERE FIS_ID = @EFF_ARBITRAJ_ID) SET @EFF_ARBITRAJ_ID = NULL;
        END

        DECLARE @EFF_SUPHELI_ID INT = CASE WHEN @SUPHELI_ISLEMLER_YETKILI_ID > 0 THEN @SUPHELI_ISLEMLER_YETKILI_ID ELSE NULL END;
        IF @EFF_SUPHELI_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_KULLANICI WHERE KULLANICI_ID = @EFF_SUPHELI_ID) SET @EFF_SUPHELI_ID = NULL;
        END

        DECLARE @EFF_YAZICI_ID INT = CASE WHEN @YAZICI_ID > 0 THEN @YAZICI_ID ELSE NULL END;

        -- 10. TL (PARA_ID = 1) Varlık Kontrolü (Vezne bakiyesi için zorunlu)
        IF OBJECT_ID('TODVZ_PARA') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM TODVZ_PARA WHERE PARA_ID = 1)
        BEGIN
          BEGIN TRY
            SET IDENTITY_INSERT TODVZ_PARA ON;
            INSERT INTO TODVZ_PARA (PARA_ID, KOD, AD) VALUES (1, 'TL', 'TURK LIRASI');
            SET IDENTITY_INSERT TODVZ_PARA OFF;
          END TRY
          BEGIN CATCH
            BEGIN TRY
              INSERT INTO TODVZ_PARA (KOD, AD) VALUES ('TL', 'TURK LIRASI');
            END TRY
            BEGIN CATCH
            END CATCH
          END CATCH
        END

        -- 11. Vezne Bakiye TL Kaydı Kontrolü
        IF OBJECT_ID('TODVZ_VEZNE_BAKIYE') IS NOT NULL AND @EFF_VEZNE_ID IS NOT NULL
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM TODVZ_VEZNE_BAKIYE WHERE VEZNE_ID = @EFF_VEZNE_ID AND PARA_ID = 1)
          BEGIN
            BEGIN TRY
              INSERT INTO TODVZ_VEZNE_BAKIYE (VEZNE_ID, PARA_ID, MIKTAR) VALUES (@EFF_VEZNE_ID, 1, 0);
            END TRY
            BEGIN CATCH
            END CATCH
          END
        END

        -- 12. Seri No / Belge No Mükerrerlik Emniyeti (kullanıcı mükerrer kaydı onayladıysa ezme)
        IF ISNULL(@MUKERRER_ONAYLI_IN, 0) = 0
        BEGIN
          IF @P_SERI_NO IS NOT NULL AND LEN(@P_SERI_NO) > 0
          BEGIN
            IF EXISTS (SELECT 1 FROM TODVZ_FIS WHERE SERI_NO = @P_SERI_NO AND (@P_FIS_ID IS NULL OR FIS_ID <> @P_FIS_ID))
            BEGIN
              SET @P_SERI_NO = NULL;
            END
          END

          IF @P_BELGE_NO IS NOT NULL AND LEN(@P_BELGE_NO) > 0
          BEGIN
            IF EXISTS (SELECT 1 FROM TODVZ_FIS WHERE BELGE_NO = @P_BELGE_NO AND (@P_FIS_ID IS NULL OR FIS_ID <> @P_FIS_ID))
            BEGIN
              SET @P_BELGE_NO = NULL;
            END
          END
        END

        -- 12.1. Fiş Seri No Otomatik Atama (G- Numaratörler: Alış #1..#4 -> TUR 0..3, Satış #1..#4 -> TUR 4..7; 10 hane)
        IF (@P_SERI_NO IS NULL OR LEN(LTRIM(RTRIM(@P_SERI_NO))) = 0)
        BEGIN
          DECLARE @CALC_FIS_DIZAYN_TIPI INT = 0;
          IF @EFF_ISTATISTIK_ID IS NOT NULL
          BEGIN
            SELECT @CALC_FIS_DIZAYN_TIPI = ISNULL(FIS_DIZAYN_TIPI, 0)
            FROM TODVZ_ISTATISTIK
            WHERE ISTATISTIK_ID = @EFF_ISTATISTIK_ID;
          END;

          DECLARE @CALC_NUM_TUR INT = @TIP * 4 + ISNULL(@CALC_FIS_DIZAYN_TIPI, 0);
          IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @CALC_NUM_TUR)
          BEGIN
            IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @TIP * 4)
              SET @CALC_NUM_TUR = @TIP * 4;
            ELSE
            BEGIN
              SELECT TOP 1 @CALC_NUM_TUR = TUR
              FROM TODVZ_NUMERATOR
              WHERE TUR BETWEEN (@TIP * 4) AND (@TIP * 4 + 3)
              ORDER BY TUR ASC;
            END;
          END;
          DECLARE @CALC_YAZICI_ID INT = NULL;

          -- TODVZ_NUMERATOR tablosundan bu türe ait yazıcı ID'sini bul (varsa atanmış yazıcıyı önceliklendir)
          IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
          BEGIN
            SELECT TOP 1 @CALC_YAZICI_ID = YAZICI_ID
            FROM TODVZ_NUMERATOR
            WHERE TUR = @CALC_NUM_TUR
            ORDER BY 
              CASE 
                WHEN @EFF_YAZICI_ID IS NOT NULL AND YAZICI_ID = @EFF_YAZICI_ID THEN 0
                WHEN YAZICI_ID IS NOT NULL AND YAZICI_ID > 0 THEN 1
                ELSE 2
              END,
              YAZICI_ID DESC;
          END;

          DECLARE @GEN_SERI_NO VARCHAR(20) = NULL;
          DECLARE @GEN_ONEK VARCHAR(10) = NULL;
          DECLARE @GEN_SIFIR BIT = 1;
          DECLARE @GEN_RET INT = 0;

          IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
          BEGIN
            -- 1. Hedef yazıcı ID ile SODVZ_NUMERATOR_URET çağrısı
            BEGIN TRY
              EXEC @GEN_RET = SODVZ_NUMERATOR_URET @CALC_NUM_TUR, @GEN_SERI_NO OUTPUT, @CALC_YAZICI_ID, @ROW_COUNT, @GEN_ONEK OUTPUT, @GEN_SIFIR OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;

            -- 2. Eğer üretilemediyse ve @CALC_YAZICI_ID NULL değildiyse, NULL yazıcı ile dene
            IF (@GEN_SERI_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_SERI_NO))) = 0) AND @CALC_YAZICI_ID IS NOT NULL
            BEGIN
              BEGIN TRY
                EXEC @GEN_RET = SODVZ_NUMERATOR_URET @CALC_NUM_TUR, @GEN_SERI_NO OUTPUT, NULL, @ROW_COUNT, @GEN_ONEK OUTPUT, @GEN_SIFIR OUTPUT;
              END TRY
              BEGIN CATCH
              END CATCH;
            END;

            -- 3. Eğer hala üretilemediyse ve @CALC_NUM_TUR <> (@TIP * 4), temel TUR ile dene
            IF (@GEN_SERI_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_SERI_NO))) = 0) AND @CALC_NUM_TUR <> (@TIP * 4)
            BEGIN
              DECLARE @BASE_TUR INT = @TIP * 4;
              DECLARE @BASE_YAZICI_ID INT = NULL;
              SELECT TOP 1 @BASE_YAZICI_ID = YAZICI_ID FROM TODVZ_NUMERATOR WHERE TUR = @BASE_TUR ORDER BY CASE WHEN YAZICI_ID IS NOT NULL THEN 0 ELSE 1 END, YAZICI_ID DESC;
              BEGIN TRY
                EXEC @GEN_RET = SODVZ_NUMERATOR_URET @BASE_TUR, @GEN_SERI_NO OUTPUT, @BASE_YAZICI_ID, @ROW_COUNT, @GEN_ONEK OUTPUT, @GEN_SIFIR OUTPUT;
              END TRY
              BEGIN CATCH
              END CATCH;
            END;
          END;

          -- 4. Eğer prosedürden başarıyla seri no üretildiyse ata (G- Numaratörler öneki + 10 hane; öne 0 konduysa ilk hane fiş dizayn tipi)
          IF @GEN_SERI_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@GEN_SERI_NO))) > 0
          BEGIN
            SET @P_SERI_NO = LTRIM(RTRIM(@GEN_SERI_NO));
            IF @GEN_SIFIR = 1
            BEGIN
              DECLARE @GS_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@GEN_ONEK, '')));
              DECLARE @GS_NUM VARCHAR(50) = CASE
                WHEN LEN(@GS_ONEK) > 0 AND LEFT(@P_SERI_NO, LEN(@GS_ONEK)) = @GS_ONEK
                  THEN SUBSTRING(@P_SERI_NO, LEN(@GS_ONEK) + 1, 50)
                ELSE @P_SERI_NO
              END;
              IF LEN(@GS_NUM) > 1 AND LEFT(@GS_NUM, 1) = '0'
              BEGIN
                SET @GS_NUM = CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@GS_NUM, 2, 50);
                SET @P_SERI_NO = LEFT(@GS_ONEK + @GS_NUM, 20);
              END;
            END;
          END
          ELSE
          BEGIN
            -- 5. Numaratör tablosunda bu tür hiç tanımlı değilse, TODVZ_FIS tablosundaki son seri nodan devam et
            DECLARE @SON_SERI VARCHAR(20) = NULL;
            SELECT TOP 1 @SON_SERI = SERI_NO 
            FROM TODVZ_FIS 
            WHERE TIP = @TIP AND SERI_NO IS NOT NULL AND LEN(SERI_NO) > 0
            ORDER BY FIS_ID DESC;

            DECLARE @FALLBACK_ONEK VARCHAR(10) = CASE WHEN @TIP = 0 THEN 'A' ELSE 'S' END;
            DECLARE @SON_NUM BIGINT = 0;
            IF @SON_SERI IS NOT NULL
            BEGIN
              DECLARE @DIGITS VARCHAR(30) = '';
              DECLARE @SERI_PREFIX VARCHAR(30) = '';
              DECLARE @POS INT = 1;
              WHILE @POS <= LEN(@SON_SERI)
              BEGIN
                DECLARE @CH_S CHAR(1) = SUBSTRING(@SON_SERI, @POS, 1);
                IF @CH_S LIKE '[0-9]'
                  SET @DIGITS = @DIGITS + @CH_S;
                ELSE IF LEN(@DIGITS) = 0
                  SET @SERI_PREFIX = @SERI_PREFIX + @CH_S;
                SET @POS = @POS + 1;
              END;
              IF LEN(@DIGITS) > 0
              BEGIN
                SET @SON_NUM = ISNULL(TRY_CAST(@DIGITS AS BIGINT), 0);
                DECLARE @NEXT_SERI_STR VARCHAR(30) = CAST((@SON_NUM + 1) AS VARCHAR(30));
                IF LEN(@NEXT_SERI_STR) < LEN(@DIGITS)
                  SET @NEXT_SERI_STR = REPLICATE('0', LEN(@DIGITS) - LEN(@NEXT_SERI_STR)) + @NEXT_SERI_STR;
                SET @P_SERI_NO = @SERI_PREFIX + @NEXT_SERI_STR;
              END
              ELSE
              BEGIN
                SET @P_SERI_NO = @FALLBACK_ONEK + '000000001';
              END;
            END
            ELSE
            BEGIN
              SET @P_SERI_NO = @FALLBACK_ONEK + '000000001';
            END;
          END;

          -- Otomatik üretilen Seri No TODVZ_FIS içinde zaten kayıtlıysa (numaratör geri kalmışsa) çakışmayan ilk numaraya ilerle
          DECLARE @AUTO_SERI_RETRY INT = 0;
          WHILE @AUTO_SERI_RETRY < 200 AND @P_SERI_NO IS NOT NULL AND EXISTS (SELECT 1 FROM TODVZ_FIS WHERE SERI_NO = @P_SERI_NO)
          BEGIN
            SET @AUTO_SERI_RETRY = @AUTO_SERI_RETRY + 1;
            DECLARE @PREV_AUTO_SERI VARCHAR(20) = @P_SERI_NO;
            DECLARE @NEXT_GEN_SERI VARCHAR(20) = NULL;
            IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
            BEGIN
              BEGIN TRY
                EXEC @GEN_RET = SODVZ_NUMERATOR_URET @CALC_NUM_TUR, @NEXT_GEN_SERI OUTPUT, @CALC_YAZICI_ID, @ROW_COUNT, @GEN_ONEK OUTPUT, @GEN_SIFIR OUTPUT;
              END TRY
              BEGIN CATCH
              END CATCH;
            END;
            IF @NEXT_GEN_SERI IS NOT NULL AND LEN(LTRIM(RTRIM(@NEXT_GEN_SERI))) > 0 AND LTRIM(RTRIM(@NEXT_GEN_SERI)) <> @PREV_AUTO_SERI
            BEGIN
              SET @P_SERI_NO = LTRIM(RTRIM(@NEXT_GEN_SERI));
              IF @GEN_SIFIR = 1
              BEGIN
                DECLARE @GSR_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@GEN_ONEK, '')));
                DECLARE @GSR_NUM VARCHAR(50) = CASE
                  WHEN LEN(@GSR_ONEK) > 0 AND LEFT(@P_SERI_NO, LEN(@GSR_ONEK)) = @GSR_ONEK
                    THEN SUBSTRING(@P_SERI_NO, LEN(@GSR_ONEK) + 1, 50)
                  ELSE @P_SERI_NO
                END;
                IF LEN(@GSR_NUM) > 1 AND LEFT(@GSR_NUM, 1) = '0'
                BEGIN
                  SET @GSR_NUM = CAST(ISNULL(@CALC_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@GSR_NUM, 2, 50);
                  SET @P_SERI_NO = LEFT(@GSR_ONEK + @GSR_NUM, 20);
                END;
              END;
            END
            ELSE
            BEGIN
              DECLARE @RS_DIGITS VARCHAR(30) = '';
              DECLARE @RS_PREFIX VARCHAR(30) = '';
              DECLARE @RS_I INT = 1;
              WHILE @RS_I <= LEN(RTRIM(@PREV_AUTO_SERI))
              BEGIN
                DECLARE @RS_CH CHAR(1) = SUBSTRING(RTRIM(@PREV_AUTO_SERI), @RS_I, 1);
                IF @RS_CH LIKE '[0-9]'
                  SET @RS_DIGITS = @RS_DIGITS + @RS_CH;
                ELSE IF LEN(@RS_DIGITS) = 0
                  SET @RS_PREFIX = @RS_PREFIX + @RS_CH;
                SET @RS_I = @RS_I + 1;
              END;
              DECLARE @RS_DLEN INT = CASE WHEN LEN(@RS_DIGITS) > 0 THEN LEN(@RS_DIGITS) ELSE 6 END;
              DECLARE @RS_NUM BIGINT = ISNULL(TRY_CAST(@RS_DIGITS AS BIGINT), 0) + 1;
              DECLARE @RS_STR VARCHAR(30) = CAST(@RS_NUM AS VARCHAR(30));
              IF LEN(@RS_STR) < @RS_DLEN
                SET @RS_STR = REPLICATE('0', @RS_DLEN - LEN(@RS_STR)) + @RS_STR;
              SET @P_SERI_NO = LEFT(ISNULL(@RS_PREFIX, '') + @RS_STR, 20);
            END;
          END;
        END;

        -- Geçici tablodaki satırların SERI_NO alanını ardışık olarak dağıt
        IF @P_SERI_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@P_SERI_NO))) > 0
        BEGIN
          DECLARE @D_SERI VARCHAR(30) = '';
          DECLARE @PR_SERI VARCHAR(30) = '';
          DECLARE @PS_IDX INT = 1;
          WHILE @PS_IDX <= LEN(RTRIM(@P_SERI_NO))
          BEGIN
            DECLARE @CHS CHAR(1) = SUBSTRING(RTRIM(@P_SERI_NO), @PS_IDX, 1);
            IF @CHS LIKE '[0-9]'
              SET @D_SERI = @D_SERI + @CHS;
            ELSE IF LEN(@D_SERI) = 0
              SET @PR_SERI = @PR_SERI + @CHS;
            SET @PS_IDX = @PS_IDX + 1;
          END;

          DECLARE @SERI_DLEN INT = LEN(@D_SERI);
          DECLARE @SERI_VAL BIGINT = ISNULL(TRY_CAST(@D_SERI AS BIGINT), 1);
          IF @SERI_VAL IS NULL SET @SERI_VAL = 1;

          DECLARE @CURR_SATIR_SERI INT = 0;
          WHILE @CURR_SATIR_SERI < @ROW_COUNT
          BEGIN
            DECLARE @LINE_SERI VARCHAR(30) = '';
            IF @SERI_DLEN > 0
            BEGIN
              DECLARE @S_NUM_STR VARCHAR(30) = CAST((@SERI_VAL + @CURR_SATIR_SERI) AS VARCHAR(30));
              IF LEN(@S_NUM_STR) < @SERI_DLEN
                SET @S_NUM_STR = REPLICATE('0', @SERI_DLEN - LEN(@S_NUM_STR)) + @S_NUM_STR;
              SET @LINE_SERI = @PR_SERI + @S_NUM_STR;
            END
            ELSE
            BEGIN
              SET @LINE_SERI = @P_SERI_NO;
            END;

            UPDATE #TODVZ_ISKELE_FIS_SATIRI 
            SET SERI_NO = @LINE_SERI 
            WHERE SATIR_NO = @CURR_SATIR_SERI AND (SERI_NO IS NULL OR LEN(LTRIM(RTRIM(SERI_NO))) = 0);

            SET @CURR_SATIR_SERI = @CURR_SATIR_SERI + 1;
          END;
        END;

        -- 12.2. Belge No Otomatik Atama (G- Numaratörler: e-Alış #1..#4 -> TUR 14..17, e-Satış #1..#4 -> TUR 18..21; 16 hane)
        IF (@P_BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@P_BELGE_NO))) = 0)
        BEGIN
          DECLARE @CALC_BELGE_FIS_DIZAYN_TIPI INT = 0;
          IF @EFF_ISTATISTIK_ID IS NOT NULL
          BEGIN
            SELECT @CALC_BELGE_FIS_DIZAYN_TIPI = ISNULL(FIS_DIZAYN_TIPI, 0)
            FROM TODVZ_ISTATISTIK
            WHERE ISTATISTIK_ID = @EFF_ISTATISTIK_ID;
          END;

          -- e-Döviz Fişi Belge No Numaratör Türü (Alış: 14..17, Satış: 18..21)
          DECLARE @E_BELGE_NUM_TUR INT = 14 + @TIP * 4 + ISNULL(@CALC_BELGE_FIS_DIZAYN_TIPI, 0);
          DECLARE @E_BELGE_BASE_TUR INT = 14 + @TIP * 4;
          DECLARE @STD_BELGE_NUM_TUR INT = CASE WHEN @TIP = 0 THEN 8 ELSE 9 END;
          DECLARE @TARGET_BELGE_TUR INT = @E_BELGE_NUM_TUR;

          -- Hedef e-belge numaratörü tanımlı değilse önce aynı yönün #1 e-belge numaratörüne (14/18), sonra diğer tanımlı e-belgeye, sonra 8/9'a düş
          IF OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
          BEGIN
            IF NOT EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @E_BELGE_NUM_TUR)
            BEGIN
              IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR = @E_BELGE_BASE_TUR)
                SET @TARGET_BELGE_TUR = @E_BELGE_BASE_TUR;
              ELSE IF EXISTS (SELECT 1 FROM TODVZ_NUMERATOR WHERE TUR BETWEEN (14 + @TIP * 4) AND (17 + @TIP * 4))
                SELECT TOP 1 @TARGET_BELGE_TUR = TUR FROM TODVZ_NUMERATOR WHERE TUR BETWEEN (14 + @TIP * 4) AND (17 + @TIP * 4) ORDER BY TUR ASC;
              ELSE
                SET @TARGET_BELGE_TUR = @STD_BELGE_NUM_TUR;
            END;
          END;

          DECLARE @GEN_BELGE_NO VARCHAR(50) = NULL;
          DECLARE @GEN_B_ONEK VARCHAR(20) = NULL;
          DECLARE @GEN_B_SIFIR BIT = 1;
          DECLARE @GEN_B_RET INT = 0;

          IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
          BEGIN
            -- 1. Hedef Belge Numaratörü ile SODVZ_NUMERATOR_URET çağrısı
            BEGIN TRY
              EXEC @GEN_B_RET = SODVZ_NUMERATOR_URET @TARGET_BELGE_TUR, @GEN_BELGE_NO OUTPUT, @CALC_YAZICI_ID, @ROW_COUNT, @GEN_B_ONEK OUTPUT, @GEN_B_SIFIR OUTPUT;
            END TRY
            BEGIN CATCH
            END CATCH;

            -- 2. Eğer üretilemediyse ve NULL yazıcı ile dene
            IF (@GEN_BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_BELGE_NO))) = 0)
            BEGIN
              BEGIN TRY
                EXEC @GEN_B_RET = SODVZ_NUMERATOR_URET @TARGET_BELGE_TUR, @GEN_BELGE_NO OUTPUT, NULL, @ROW_COUNT, @GEN_B_ONEK OUTPUT, @GEN_B_SIFIR OUTPUT;
              END TRY
              BEGIN CATCH
              END CATCH;
            END;

            -- 3. Eğer hala üretilemediyse ve @TARGET_BELGE_TUR <> @STD_BELGE_NUM_TUR, standart tür ile dene
            IF (@GEN_BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_BELGE_NO))) = 0) AND @TARGET_BELGE_TUR <> @STD_BELGE_NUM_TUR
            BEGIN
              BEGIN TRY
                EXEC @GEN_B_RET = SODVZ_NUMERATOR_URET @STD_BELGE_NUM_TUR, @GEN_BELGE_NO OUTPUT, NULL, @ROW_COUNT, @GEN_B_ONEK OUTPUT, @GEN_B_SIFIR OUTPUT;
              END TRY
              BEGIN CATCH
              END CATCH;
            END;
          END;

          -- 4. Eğer prosedürden üretilemediyse TODVZ_NUMERATOR tablosundan doğrudan üret ve sayacı artır
          IF (@GEN_BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(@GEN_BELGE_NO))) = 0) AND OBJECT_ID('TODVZ_NUMERATOR') IS NOT NULL
          BEGIN
            DECLARE @NUM_ONEK VARCHAR(50) = NULL;
            DECLARE @NUM_BASLANGIC BIGINT = NULL;
            DECLARE @NUM_BITIS BIGINT = 0;
            DECLARE @NUM_UZUNLUK INT = 16;
            DECLARE @NUM_SIFIR BIT = 1;
            DECLARE @FOUND_B_TUR INT = NULL;

            SELECT TOP 1 
              @FOUND_B_TUR = TUR,
              @NUM_ONEK = LTRIM(RTRIM(ISNULL(ONEK, ''))),
              @NUM_BASLANGIC = ISNULL(BASLANGIC, 1),
              @NUM_BITIS = ISNULL(BITIS, 0),
              @NUM_UZUNLUK = CASE WHEN ISNULL(UZUNLUK, 0) > 0 THEN UZUNLUK WHEN TUR BETWEEN 14 AND 21 THEN 16 ELSE 10 END,
              @NUM_SIFIR = ISNULL(ONUNE_SIFIR_KOY, 1)
            FROM TODVZ_NUMERATOR
            WHERE TUR IN (@TARGET_BELGE_TUR, @STD_BELGE_NUM_TUR, @E_BELGE_NUM_TUR)
            ORDER BY CASE WHEN TUR = @TARGET_BELGE_TUR THEN 0 WHEN TUR = @E_BELGE_NUM_TUR THEN 1 ELSE 2 END;

            IF @FOUND_B_TUR IS NOT NULL AND @NUM_BASLANGIC IS NOT NULL
            BEGIN
              DECLARE @RAW_NUM_STR VARCHAR(50) = CAST(@NUM_BASLANGIC AS VARCHAR(50));
              DECLARE @PAD_B_LEN INT = @NUM_UZUNLUK - LEN(ISNULL(@NUM_ONEK, ''));
              IF @PAD_B_LEN < 1 SET @PAD_B_LEN = 1;
              IF @NUM_SIFIR = 1
              BEGIN
                IF LEN(@RAW_NUM_STR) < @PAD_B_LEN
                  SET @RAW_NUM_STR = REPLICATE('0', @PAD_B_LEN - LEN(@RAW_NUM_STR)) + @RAW_NUM_STR;
              END;
              SET @GEN_BELGE_NO = ISNULL(@NUM_ONEK, '') + @RAW_NUM_STR;

              UPDATE TODVZ_NUMERATOR
              SET BASLANGIC = @NUM_BASLANGIC + @ROW_COUNT
              WHERE TUR = @FOUND_B_TUR;
            END;
          END;

          -- 5. Numaratörden gelen değeri doğrudan ata (G- Numaratörler öneki + 16 hane; öne 0 konduysa ilk hane fiş dizayn tipi)
          IF @GEN_BELGE_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@GEN_BELGE_NO))) > 0
          BEGIN
            SET @P_BELGE_NO = LTRIM(RTRIM(@GEN_BELGE_NO));
            IF @GEN_B_SIFIR = 1
            BEGIN
              DECLARE @GB_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@GEN_B_ONEK, '')));
              DECLARE @GB_NUM VARCHAR(50) = CASE
                WHEN LEN(@GB_ONEK) > 0 AND LEFT(@P_BELGE_NO, LEN(@GB_ONEK)) = @GB_ONEK
                  THEN SUBSTRING(@P_BELGE_NO, LEN(@GB_ONEK) + 1, 50)
                ELSE @P_BELGE_NO
              END;
              IF LEN(@GB_NUM) > 1 AND LEFT(@GB_NUM, 1) = '0'
              BEGIN
                SET @GB_NUM = CAST(ISNULL(@CALC_BELGE_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@GB_NUM, 2, 50);
                SET @P_BELGE_NO = LEFT(@GB_ONEK + @GB_NUM, 50);
              END;
            END;
          END
          ELSE
          BEGIN
            DECLARE @SON_BELGE VARCHAR(50) = NULL;
            SELECT TOP 1 @SON_BELGE = BELGE_NO 
            FROM TODVZ_FIS 
            WHERE TIP = @TIP AND BELGE_NO IS NOT NULL AND LEN(BELGE_NO) > 0
            ORDER BY FIS_ID DESC;

            DECLARE @FALLBACK_B_ONEK VARCHAR(10) = CASE WHEN @TIP = 0 THEN 'EDA' ELSE 'EDS' END;
            DECLARE @SON_B_NUM BIGINT = 0;
            IF @SON_BELGE IS NOT NULL
            BEGIN
              DECLARE @B_DIGITS VARCHAR(30) = '';
              DECLARE @B_PREFIX VARCHAR(30) = '';
              DECLARE @B_POS INT = 1;
              WHILE @B_POS <= LEN(@SON_BELGE)
              BEGIN
                DECLARE @B_CH CHAR(1) = SUBSTRING(@SON_BELGE, @B_POS, 1);
                IF @B_CH LIKE '[0-9]'
                  SET @B_DIGITS = @B_DIGITS + @B_CH;
                ELSE IF LEN(@B_DIGITS) = 0
                  SET @B_PREFIX = @B_PREFIX + @B_CH;
                SET @B_POS = @B_POS + 1;
              END;
              IF LEN(@B_DIGITS) > 0
              BEGIN
                SET @SON_B_NUM = ISNULL(TRY_CAST(@B_DIGITS AS BIGINT), 0);
                DECLARE @NEXT_B_STR VARCHAR(30) = CAST((@SON_B_NUM + 1) AS VARCHAR(30));
                IF LEN(@NEXT_B_STR) < LEN(@B_DIGITS)
                  SET @NEXT_B_STR = REPLICATE('0', LEN(@B_DIGITS) - LEN(@NEXT_B_STR)) + @NEXT_B_STR;
                SET @P_BELGE_NO = @B_PREFIX + @NEXT_B_STR;
              END
              ELSE
              BEGIN
                SET @P_BELGE_NO = @FALLBACK_B_ONEK + '0000000000001';
              END;
            END
            ELSE
            BEGIN
              SET @P_BELGE_NO = @FALLBACK_B_ONEK + '0000000000001';
            END;
          END;

          -- Otomatik üretilen Belge No TODVZ_FIS içinde zaten kayıtlıysa çakışmayan ilk numaraya ilerle
          DECLARE @AUTO_BELGE_RETRY INT = 0;
          WHILE @AUTO_BELGE_RETRY < 200 AND @P_BELGE_NO IS NOT NULL AND EXISTS (SELECT 1 FROM TODVZ_FIS WHERE BELGE_NO = @P_BELGE_NO)
          BEGIN
            SET @AUTO_BELGE_RETRY = @AUTO_BELGE_RETRY + 1;
            DECLARE @PREV_AUTO_BELGE VARCHAR(50) = @P_BELGE_NO;
            DECLARE @NEXT_GEN_BELGE VARCHAR(50) = NULL;
            IF OBJECT_ID('SODVZ_NUMERATOR_URET') IS NOT NULL
            BEGIN
              BEGIN TRY
                EXEC @GEN_B_RET = SODVZ_NUMERATOR_URET @TARGET_BELGE_TUR, @NEXT_GEN_BELGE OUTPUT, @CALC_YAZICI_ID, @ROW_COUNT, @GEN_B_ONEK OUTPUT, @GEN_B_SIFIR OUTPUT;
              END TRY
              BEGIN CATCH
              END CATCH;
            END;
            IF @NEXT_GEN_BELGE IS NOT NULL AND LEN(LTRIM(RTRIM(@NEXT_GEN_BELGE))) > 0 AND LTRIM(RTRIM(@NEXT_GEN_BELGE)) <> @PREV_AUTO_BELGE
            BEGIN
              SET @P_BELGE_NO = LTRIM(RTRIM(@NEXT_GEN_BELGE));
              IF @GEN_B_SIFIR = 1
              BEGIN
                DECLARE @GBR_ONEK VARCHAR(50) = LTRIM(RTRIM(ISNULL(@GEN_B_ONEK, '')));
                DECLARE @GBR_NUM VARCHAR(50) = CASE
                  WHEN LEN(@GBR_ONEK) > 0 AND LEFT(@P_BELGE_NO, LEN(@GBR_ONEK)) = @GBR_ONEK
                    THEN SUBSTRING(@P_BELGE_NO, LEN(@GBR_ONEK) + 1, 50)
                  ELSE @P_BELGE_NO
                END;
                IF LEN(@GBR_NUM) > 1 AND LEFT(@GBR_NUM, 1) = '0'
                BEGIN
                  SET @GBR_NUM = CAST(ISNULL(@CALC_BELGE_FIS_DIZAYN_TIPI, 0) AS VARCHAR(1)) + SUBSTRING(@GBR_NUM, 2, 50);
                  SET @P_BELGE_NO = LEFT(@GBR_ONEK + @GBR_NUM, 50);
                END;
              END;
            END
            ELSE
            BEGIN
              DECLARE @RB_DIGITS VARCHAR(30) = '';
              DECLARE @RB_PREFIX VARCHAR(30) = '';
              DECLARE @RB_I INT = 1;
              WHILE @RB_I <= LEN(RTRIM(@PREV_AUTO_BELGE))
              BEGIN
                DECLARE @RB_CH CHAR(1) = SUBSTRING(RTRIM(@PREV_AUTO_BELGE), @RB_I, 1);
                IF @RB_CH LIKE '[0-9]'
                  SET @RB_DIGITS = @RB_DIGITS + @RB_CH;
                ELSE IF LEN(@RB_DIGITS) = 0
                  SET @RB_PREFIX = @RB_PREFIX + @RB_CH;
                SET @RB_I = @RB_I + 1;
              END;
              DECLARE @RB_DLEN INT = CASE WHEN LEN(@RB_DIGITS) > 0 THEN LEN(@RB_DIGITS) ELSE 13 END;
              DECLARE @RB_NUM BIGINT = ISNULL(TRY_CAST(@RB_DIGITS AS BIGINT), 0) + 1;
              DECLARE @RB_STR VARCHAR(30) = CAST(@RB_NUM AS VARCHAR(30));
              IF LEN(@RB_STR) < @RB_DLEN
                SET @RB_STR = REPLICATE('0', @RB_DLEN - LEN(@RB_STR)) + @RB_STR;
              SET @P_BELGE_NO = LEFT(ISNULL(@RB_PREFIX, '') + @RB_STR, 50);
            END;
          END;
        END;

        -- Geçici tablodaki satırların BELGE_NO alanını ardışık olarak dağıt
        IF @P_BELGE_NO IS NOT NULL AND LEN(LTRIM(RTRIM(@P_BELGE_NO))) > 0
        BEGIN
          DECLARE @D_BELGE VARCHAR(30) = '';
          DECLARE @PR_BELGE VARCHAR(30) = '';
          DECLARE @PB_IDX INT = 1;
          WHILE @PB_IDX <= LEN(RTRIM(@P_BELGE_NO))
          BEGIN
            DECLARE @CHB CHAR(1) = SUBSTRING(RTRIM(@P_BELGE_NO), @PB_IDX, 1);
            IF @CHB LIKE '[0-9]'
              SET @D_BELGE = @D_BELGE + @CHB;
            ELSE IF LEN(@D_BELGE) = 0
              SET @PR_BELGE = @PR_BELGE + @CHB;
            SET @PB_IDX = @PB_IDX + 1;
          END;

          DECLARE @BELGE_DLEN INT = LEN(@D_BELGE);
          DECLARE @BELGE_VAL BIGINT = ISNULL(TRY_CAST(@D_BELGE AS BIGINT), 1);
          IF @BELGE_VAL IS NULL SET @BELGE_VAL = 1;

          DECLARE @CURR_SATIR_BELGE INT = 0;
          WHILE @CURR_SATIR_BELGE < @ROW_COUNT
          BEGIN
            DECLARE @LINE_BELGE VARCHAR(50) = '';
            IF @BELGE_DLEN > 0
            BEGIN
              DECLARE @B_NUM_STR VARCHAR(30) = CAST((@BELGE_VAL + @CURR_SATIR_BELGE) AS VARCHAR(30));
              IF LEN(@B_NUM_STR) < @BELGE_DLEN
                SET @B_NUM_STR = REPLICATE('0', @BELGE_DLEN - LEN(@B_NUM_STR)) + @B_NUM_STR;
              SET @LINE_BELGE = @PR_BELGE + @B_NUM_STR;
            END
            ELSE
            BEGIN
              SET @LINE_BELGE = @P_BELGE_NO;
            END;

            UPDATE #TODVZ_ISKELE_FIS_SATIRI 
            SET BELGE_NO = @LINE_BELGE 
            WHERE SATIR_NO = @CURR_SATIR_BELGE AND (BELGE_NO IS NULL OR LEN(LTRIM(RTRIM(BELGE_NO))) = 0);

            SET @CURR_SATIR_BELGE = @CURR_SATIR_BELGE + 1;
          END;
        END;

        -- Her satır için benzersiz ETTN oluşturulduğundan emin ol
        UPDATE #TODVZ_ISKELE_FIS_SATIRI SET ETTN = NEWID() WHERE ETTN IS NULL;

        -- 13. Geçici Tablodaki Satırların Para ID ve Banka ID Kontrolü
        IF OBJECT_ID('TODVZ_PARA') IS NOT NULL
        BEGIN
          DECLARE @DEFAULT_PARA_ID INT;
          SELECT TOP 1 @DEFAULT_PARA_ID = PARA_ID FROM TODVZ_PARA ORDER BY PARA_ID ASC;

          UPDATE #TODVZ_ISKELE_FIS_SATIRI
          SET PARA_ID = @DEFAULT_PARA_ID
          WHERE NOT EXISTS (SELECT 1 FROM TODVZ_PARA P WHERE P.PARA_ID = #TODVZ_ISKELE_FIS_SATIRI.PARA_ID);
        END

        IF OBJECT_ID('TODVZ_CARI_KART') IS NOT NULL
        BEGIN
          UPDATE #TODVZ_ISKELE_FIS_SATIRI
          SET BANKA_HESABI_ID = NULL
          WHERE BANKA_HESABI_ID IS NOT NULL AND NOT EXISTS (SELECT 1 FROM TODVZ_CARI_KART WHERE CARI_KART_ID = #TODVZ_ISKELE_FIS_SATIRI.BANKA_HESABI_ID);
        END

        DECLARE @EXEC_UNVAN VARCHAR(200) = CASE 
          WHEN @UNVAN IS NULL OR LTRIM(RTRIM(@UNVAN)) = '' OR @UNVAN = 'İsim beyan edilmemiştir' OR @UNVAN = 'İSİM BEYAN EDİLMEMİŞTİR' 
          THEN 'İSİM BEYAN EDİLMEMİŞTİR.' 
          ELSE @UNVAN 
        END;

        DECLARE @EXEC_VKN VARCHAR(20) = CASE 
          WHEN @VERGI_KIMLIK_NO IS NULL OR LTRIM(RTRIM(@VERGI_KIMLIK_NO)) = '' 
          THEN '11111111111' 
          ELSE @VERGI_KIMLIK_NO 
        END;

        DECLARE @EXEC_ADRES VARCHAR(100) = CASE 
          WHEN @ADRES IS NULL OR LTRIM(RTRIM(@ADRES)) = '' 
          THEN '-' 
          ELSE @ADRES 
        END;

        DECLARE @SYNC_TL_PARA_ID INT = ISNULL((SELECT TOP 1 PARA_ID FROM TODVZ_PARA WHERE UPPER(LTRIM(RTRIM(KOD))) IN ('TL', 'TRY', 'TRL') ORDER BY PARA_ID ASC), 1);
        DECLARE @PRE_VEZNE_BAKIYE TABLE (VEZNE_ID INT, PARA_ID INT, MIKTAR FLOAT);
        DECLARE @EXP_VEZNE_DELTA TABLE (VEZNE_ID INT, PARA_ID INT, DELTA FLOAT);
        DECLARE @OLD_SYNC_VEZNE_ID INT = NULL;

        IF OBJECT_ID('TODVZ_VEZNE_BAKIYE') IS NOT NULL
        BEGIN
          IF @P_FIS_ID IS NOT NULL AND @P_FIS_ID > 0
          BEGIN
            DECLARE @OLD_S_TIP TINYINT, @OLD_S_IPTAL BIT, @OLD_S_BANKA INT, @OLD_S_ODEME FLOAT;
            SELECT @OLD_SYNC_VEZNE_ID = VEZNE_ID, @OLD_S_TIP = TIP, @OLD_S_IPTAL = ISNULL(IPTAL, 0),
                   @OLD_S_BANKA = BANKA_HESABI_ID, @OLD_S_ODEME = ISNULL(ODEME_TUTARI, 0)
            FROM TODVZ_FIS WHERE FIS_ID = @P_FIS_ID;

            IF @OLD_S_IPTAL = 0 AND @OLD_SYNC_VEZNE_ID IS NOT NULL
            BEGIN
              INSERT INTO @EXP_VEZNE_DELTA (VEZNE_ID, PARA_ID, DELTA)
              SELECT @OLD_SYNC_VEZNE_ID, PARA_ID, -SUM(CASE @OLD_S_TIP WHEN 0 THEN ISNULL(MIKTAR, 0) ELSE -ISNULL(MIKTAR, 0) END)
              FROM TODVZ_FIS_SATIRI
              WHERE FIS_ID = @P_FIS_ID AND BANKA_HESABI_ID IS NULL
              GROUP BY PARA_ID;

              IF @OLD_S_ODEME <> 0 AND (@OLD_S_BANKA IS NULL OR @OLD_S_ODEME > 0)
              BEGIN
                INSERT INTO @EXP_VEZNE_DELTA (VEZNE_ID, PARA_ID, DELTA)
                VALUES (@OLD_SYNC_VEZNE_ID, @SYNC_TL_PARA_ID, -(CASE @OLD_S_TIP WHEN 1 THEN @OLD_S_ODEME ELSE -@OLD_S_ODEME END));
              END;
            END;
          END;

          INSERT INTO @PRE_VEZNE_BAKIYE (VEZNE_ID, PARA_ID, MIKTAR)
          SELECT VEZNE_ID, PARA_ID, ISNULL(MIKTAR, 0)
          FROM TODVZ_VEZNE_BAKIYE
          WHERE VEZNE_ID = @EFF_VEZNE_ID OR (@OLD_SYNC_VEZNE_ID IS NOT NULL AND VEZNE_ID = @OLD_SYNC_VEZNE_ID);
        END;

        EXEC [dbo].[SODVZ_FIS_KAYDET]
          @FIS_ID = @P_FIS_ID OUTPUT,
          @VEZNE_ID = @EFF_VEZNE_ID,
          @TIP = @TIP,
          @TARIH = @TARIH,
          @ZAMAN = @ZAMAN,
          @SERI_NO = @P_SERI_NO OUTPUT,
          @BELGE_NO = @P_BELGE_NO OUTPUT,
          @GELIS_NEDENI = @GELIS_NEDENI,
          @KUR_TURU = @KUR_TURU,
          @ISTATISTIK_ID = @EFF_ISTATISTIK_ID,
          @CARI_KART_ID = @EFF_CARI_KART_ID,
          @UNVAN = @EXEC_UNVAN,
          @KISILIK_TIPI = @KISILIK_TIPI,
          @UYRUK_ID = @EFF_UYRUK_ID,
          @ULKE_ID = @EFF_ULKE_ID,
          @PASAPORT_NO = @PASAPORT_NO,
          @HUKUKI_YAPI_ID = @EFF_HUKUKI_YAPI_ID,
          @VERGI_DAIRESI_ID = @EFF_VERGI_DAIRESI_ID,
          @VERGI_KIMLIK_NO = @EXEC_VKN,
          @BABA_ADI = @BABA_ADI,
          @ADRES = @EXEC_ADRES,
          @ILCE_ID = @EFF_ILCE_ID,
          @POSTA_KODU_ID = @EFF_POSTA_KODU_ID,
          @IL_ID = @EFF_IL_ID,
          @VEKIL_TURU = @VEKIL_TURU,
          @VEKIL_KISILIK_TIPI = @VEKIL_KISILIK_TIPI,
          @VEKIL_ADI = @VEKIL_ADI,
          @VEKIL_KIMLIK_NO = @VEKIL_KIMLIK_NO,
          @TOPLAM_TUTAR = @TOPLAM_TUTAR,
          @YUVARLAMA = @YUVARLAMA,
          @ODEME_TUTARI = @ODEME_TUTARI,
          @BANKA_HESABI_ID = @EFF_BANKA_HESABI_ID,
          @KMV_UYGULAMA_SEKLI = @KMV_UYGULAMA_SEKLI,
          @EPOSTA = @EPOSTA,
          @MERKEZ_USD_KURU = @MERKEZ_USD_KURU,
          @GISE_USD_KURU = @GISE_USD_KURU,
          @GM_BEYANNAME_TARIH = @GM_BEYANNAME_TARIH,
          @GM_BEYANNAME_NO = @GM_BEYANNAME_NO,
          @GM_DOVIZ_TARIH = @GM_DOVIZ_TARIH,
          @GM_DOVIZ_SAYI = @GM_DOVIZ_SAYI,
          @GM_TEYIT_TARIH = @GM_TEYIT_TARIH,
          @GM_TEYIT_SAYI = @GM_TEYIT_SAYI,
          @GM_FATURA_NO = @GM_FATURA_NO,
          @ARBITRAJ_ID = @EFF_ARBITRAJ_ID,
          @TELEFON_NO = @TELEFON_NO,
          @MESLEK_ID = @EFF_MESLEK_ID,
          @DOGUM_TARIHI = @DOGUM_TARIHI,
          @DOGUM_YERI = @DOGUM_YERI,
          @KIMLIK_SERI_NO = @KIMLIK_SERI_NO,
          @ANNE_ADI = @ANNE_ADI,
          @IPTAL = @IPTAL,
          @IPTAL_TARIHI = @IPTAL_TARIHI,
          @MASAK_LISTESINDE_VAR = @MASAK_LISTESINDE_VAR,
          @SUPHELI_ISLEMLER_YETKILI_ID = @EFF_SUPHELI_ID,
          @YUVARLAMA_ARALIGI = @YUVARLAMA_ARALIGI,
          @YUVARLAMA_ESIGI = @YUVARLAMA_ESIGI,
          @E_FATURA_POSTA_KUTUSU = @E_FATURA_POSTA_KUTUSU,
          @BELGE_TURU = @BELGE_TURU,
          @KIMLIK_GECERLILIK_TARIHI = @KIMLIK_GECERLILIK_TARIHI,
          @KIMLIK_BELGE_TURU = @KIMLIK_BELGE_TURU,
          @KULLANICI_ID = @EFF_KULLANICI_ID,
          @YAZICI_ID = @EFF_YAZICI_ID,
          @GUID = @IN_GUID,
          @DEGISIKLIK_TAKIP_VAR = @DEGISIKLIK_TAKIP_VAR,
          @YENI_KAYIT = @P_YENI_KAYIT OUTPUT
          WITH RECOMPILE;

        IF @P_FIS_ID IS NOT NULL AND @P_FIS_ID > 0
        BEGIN
          UPDATE [dbo].[TODVZ_FIS]
          SET 
            UNVAN = @UNVAN,
            SERI_NO = COALESCE(NULLIF(LTRIM(RTRIM(@USER_RAW_SERI_NO)), ''), @P_SERI_NO, SERI_NO),
            BELGE_NO = COALESCE(NULLIF(LTRIM(RTRIM(@USER_RAW_BELGE_NO)), ''), @P_BELGE_NO, BELGE_NO),
            GELIS_NEDENI = @USER_RAW_GELIS_NEDENI,
            VERGI_KIMLIK_NO = @USER_RAW_VKN,
            ADRES = @USER_RAW_ADRES,
            DERNEK_AMACI = COALESCE(@CLEAN_DERNEK_AMACI, DERNEK_AMACI),
            SIRKET_TURU = COALESCE(@SIRKET_TURU_VAL, SIRKET_TURU),
            YETKILI_KISI_ID = COALESCE(@YETKILI_KISI_ID, YETKILI_KISI_ID),
            YETKILI_KISI = COALESCE(@CLEAN_YETKILI_KISI, YETKILI_KISI),
            KIMLIK_KAYNAGI = COALESCE(@CLEAN_KIMLIK_KAYNAGI, KIMLIK_KAYNAGI),
            POSTA_KODU = COALESCE(@CLEAN_POSTA_KODU, POSTA_KODU),
            ILCE = COALESCE(@CLEAN_ILCE, ILCE),
            IL = COALESCE(@CLEAN_IL, IL),
            CINSIYET = COALESCE(@CINSIYET, CINSIYET),
            MESLEK_UNVANI = COALESCE(@MESLEK_UNVANI, MESLEK_UNVANI),
            CALISTIGI_KURUM = COALESCE(@CALISTIGI_KURUM, CALISTIGI_KURUM),
            BANKA_ACIKLAMA = COALESCE(@CLEAN_BANKA_ACIKLAMA, BANKA_ACIKLAMA),
            GM_BEYANNAME_NO = @GM_BEYANNAME_NO,
            GM_BEYANNAME_TARIH = @GM_BEYANNAME_TARIH,
            GM_DOVIZ_SAYI = @GM_DOVIZ_SAYI,
            GM_DOVIZ_TARIH = @GM_DOVIZ_TARIH,
            GM_TEYIT_SAYI = @GM_TEYIT_SAYI,
            GM_TEYIT_TARIH = @GM_TEYIT_TARIH,
            GM_FATURA_NO = @GM_FATURA_NO,
            TIP = @TIP,
            TOPLAM_TUTAR = @TOPLAM_TUTAR,
            ODEME_TUTARI = @ODEME_TUTARI,
            ARBITRAJ_ID = COALESCE(@EFF_ARBITRAJ_ID, ARBITRAJ_ID),
            IS_ARBITRAJ = CASE WHEN @IS_ARBITRAJ = 1 OR @USER_RAW_GELIS_NEDENI LIKE '%Arbitraj%' THEN 1 ELSE IS_ARBITRAJ END,
            KIMLIK_DEGISTIRME_NEDENI = @KIMLIK_DEGISTIRME_NEDENI,
            KIMLIK_BELGE_DATA = @KIMLIK_BELGE_DATA,
            KIMLIK_BELGE_MIME = @KIMLIK_BELGE_MIME,
            KIMLIK_BELGE_DOSYA_ADI = @KIMLIK_BELGE_DOSYA_ADI,
            GUNCELLEME_ZAMANI = GETDATE()
          WHERE FIS_ID = @P_FIS_ID;

          IF @EFF_ARBITRAJ_ID IS NOT NULL AND @EFF_ARBITRAJ_ID > 0
          BEGIN
            UPDATE [dbo].[TODVZ_FIS]
            SET ARBITRAJ_ID = @P_FIS_ID,
                IS_ARBITRAJ = 1
            WHERE FIS_ID = @EFF_ARBITRAJ_ID;
          END

          -- Vezne Bakiye Kesin Mutabakatı (Fiş türü, istatistik, kur türü veya eski SP farkı ne olursa olsun vezneye birebir aktar)
          IF OBJECT_ID('TODVZ_VEZNE_BAKIYE') IS NOT NULL
          BEGIN
            IF @IPTAL = 0 AND @EFF_VEZNE_ID IS NOT NULL
            BEGIN
              INSERT INTO @EXP_VEZNE_DELTA (VEZNE_ID, PARA_ID, DELTA)
              SELECT @EFF_VEZNE_ID, PARA_ID, SUM(CASE @TIP WHEN 0 THEN ISNULL(MIKTAR, 0) ELSE -ISNULL(MIKTAR, 0) END)
              FROM TODVZ_FIS_SATIRI
              WHERE FIS_ID = @P_FIS_ID AND BANKA_HESABI_ID IS NULL
              GROUP BY PARA_ID;

              IF @ODEME_TUTARI <> 0 AND (@EFF_BANKA_HESABI_ID IS NULL OR @ODEME_TUTARI > 0)
              BEGIN
                INSERT INTO @EXP_VEZNE_DELTA (VEZNE_ID, PARA_ID, DELTA)
                VALUES (@EFF_VEZNE_ID, @SYNC_TL_PARA_ID, CASE @TIP WHEN 1 THEN @ODEME_TUTARI ELSE -@ODEME_TUTARI END);
              END;
            END;

            DECLARE @VEZNE_DIFF TABLE (VEZNE_ID INT, PARA_ID INT, CORR FLOAT);
            INSERT INTO @VEZNE_DIFF (VEZNE_ID, PARA_ID, CORR)
            SELECT
              COALESCE(E.VEZNE_ID, P.VEZNE_ID, C.VEZNE_ID) AS VEZNE_ID,
              COALESCE(E.PARA_ID, P.PARA_ID, C.PARA_ID) AS PARA_ID,
              ISNULL(E.EXP_M, 0) - (ISNULL(C.MIKTAR, 0) - ISNULL(P.MIKTAR, 0)) AS CORR
            FROM (SELECT VEZNE_ID, PARA_ID, SUM(DELTA) AS EXP_M FROM @EXP_VEZNE_DELTA GROUP BY VEZNE_ID, PARA_ID) E
            FULL OUTER JOIN @PRE_VEZNE_BAKIYE P ON P.VEZNE_ID = E.VEZNE_ID AND P.PARA_ID = E.PARA_ID
            LEFT JOIN TODVZ_VEZNE_BAKIYE C
              ON C.VEZNE_ID = COALESCE(E.VEZNE_ID, P.VEZNE_ID)
             AND C.PARA_ID = COALESCE(E.PARA_ID, P.PARA_ID)
            WHERE ABS(ISNULL(E.EXP_M, 0) - (ISNULL(C.MIKTAR, 0) - ISNULL(P.MIKTAR, 0))) > 0.0001;

            UPDATE B
            SET B.MIKTAR = B.MIKTAR + D.CORR
            FROM TODVZ_VEZNE_BAKIYE B
            INNER JOIN @VEZNE_DIFF D ON D.VEZNE_ID = B.VEZNE_ID AND D.PARA_ID = B.PARA_ID;

            INSERT INTO TODVZ_VEZNE_BAKIYE (VEZNE_ID, PARA_ID, MIKTAR)
            SELECT D.VEZNE_ID, D.PARA_ID, D.CORR
            FROM @VEZNE_DIFF D
            WHERE NOT EXISTS (
              SELECT 1 FROM TODVZ_VEZNE_BAKIYE B WHERE B.VEZNE_ID = D.VEZNE_ID AND B.PARA_ID = D.PARA_ID
            );
          END;

          -- İşçilik Hareketini TODVZ_HESAP_HAREKETI tablosuna işleme (Firma Tanımlarındaki ISCILIK_HESABI)
          DECLARE @ISCILIK_HESAP_KODU VARCHAR(50) = NULL;
          DECLARE @TARGET_ISCILIK_HESAP_ID INT = NULL;
          
          SELECT TOP 1 @ISCILIK_HESAP_KODU = LTRIM(RTRIM(ISCILIK_HESABI))
          FROM [dbo].[TODVZ_TANIM] WITH (NOLOCK);

          IF (@ISCILIK_HESAP_KODU IS NOT NULL AND LEN(@ISCILIK_HESAP_KODU) > 0)
          BEGIN
            SELECT TOP 1 @TARGET_ISCILIK_HESAP_ID = HESAP_ID 
            FROM [dbo].[TODVZ_HESAP] WITH (NOLOCK) 
            WHERE UPPER(LTRIM(RTRIM(KOD))) = UPPER(@ISCILIK_HESAP_KODU) 
               OR UPPER(LTRIM(RTRIM(AD))) = UPPER(@ISCILIK_HESAP_KODU)
               OR HESAP_ID = TRY_CAST(@ISCILIK_HESAP_KODU AS INT);
          END;

          IF (@TARGET_ISCILIK_HESAP_ID IS NOT NULL)
          BEGIN
            DECLARE @TOPLAM_ISCILIK_TUTARI FLOAT = 0;
            DECLARE @TOPLAM_ISCILIK_MIKTARI FLOAT = 0;
            DECLARE @TOPLAM_ISCILIK_HAS FLOAT = 0;
            DECLARE @ISCILIK_KUR FLOAT = 0;

            SELECT 
              @TOPLAM_ISCILIK_TUTARI = ISNULL(SUM(ISNULL(ISCILIK, 0)), 0),
              @TOPLAM_ISCILIK_MIKTARI = ISNULL(SUM(CASE WHEN ISNULL(ISCILIK, 0) > 0 THEN ISNULL(MIKTAR, 0) ELSE 0 END), 0)
            FROM [dbo].[TODVZ_FIS_SATIRI] WITH (NOLOCK)
            WHERE FIS_ID = @P_FIS_ID;

            SELECT TOP 1 @ISCILIK_KUR = ISNULL(KUR, 0)
            FROM [dbo].[TODVZ_FIS_SATIRI] WITH (NOLOCK)
            WHERE FIS_ID = @P_FIS_ID AND ISNULL(ISCILIK, 0) > 0;

            IF (@ISCILIK_KUR > 0 AND @TOPLAM_ISCILIK_TUTARI > 0)
              SET @TOPLAM_ISCILIK_HAS = @TOPLAM_ISCILIK_TUTARI / @ISCILIK_KUR;

            DELETE FROM [dbo].[TODVZ_HESAP_HAREKETI] 
            WHERE ACIKLAMA LIKE '%Döviz Fişi İşçilik%' AND ACIKLAMA LIKE '%' + LTRIM(RTRIM(@P_SERI_NO)) + '%';

            IF (@TOPLAM_ISCILIK_TUTARI > 0)
            BEGIN
              DECLARE @HH_ACIKLAMA VARCHAR(200) = 'Döviz Fişi İşçilik - Fiş No: ' + LTRIM(RTRIM(@P_SERI_NO));
              DECLARE @HH_TIP TINYINT = CASE WHEN @TIP = 1 THEN 0 ELSE 1 END; -- Satış: 0 (Gelir Girişi), Alış: 1 (Çıkış)
              
              INSERT INTO [dbo].[TODVZ_HESAP_HAREKETI] (
                HESAP_ID, TARIH, ACIKLAMA, PARA_ID, MEBLAG, KDV_ORANI, KDV, TIP, VEZNE_ID,
                MIKTAR, HAS_TUTARI, KUR,
                EKLEYEN_ID, EKLEME_ZAMANI, GUNCELLEYEN_ID, GUNCELLEME_ZAMANI
              ) VALUES (
                @TARGET_ISCILIK_HESAP_ID, @TARIH, @HH_ACIKLAMA, 1, @TOPLAM_ISCILIK_TUTARI, 
                0, 0, @HH_TIP, @VEZNE_ID,
                @TOPLAM_ISCILIK_MIKTARI, @TOPLAM_ISCILIK_HAS, @ISCILIK_KUR,
                @EFF_KULLANICI_ID, GETDATE(), @EFF_KULLANICI_ID, GETDATE()
              );
            END;
          END;
        END

        IF OBJECT_ID('tempdb..#TODVZ_ISKELE_FIS_SATIRI') IS NOT NULL
          DROP TABLE #TODVZ_ISKELE_FIS_SATIRI;

        SELECT 
          @P_FIS_ID AS OUT_FIS_ID, 
          COALESCE(NULLIF(LTRIM(RTRIM(@USER_RAW_SERI_NO)), ''), @P_SERI_NO) AS OUT_SERI_NO, 
          COALESCE(NULLIF(LTRIM(RTRIM(@USER_RAW_BELGE_NO)), ''), @P_BELGE_NO) AS OUT_BELGE_NO, 
          @P_YENI_KAYIT AS OUT_YENI_KAYIT;
      `;
            const procResult = await procReq.query(batchQuery);
            const outRecord = procResult.recordset?.[0];
            savedFisId = outRecord?.OUT_FIS_ID || targetFisId || 0;
            seriNo = userRawSeriNo ? userRawSeriNo : (outRecord?.OUT_SERI_NO || null);
            belgeNo = userRawBelgeNo ? userRawBelgeNo : (outRecord?.OUT_BELGE_NO || null);
            // If savedFisId is still 0, try to resolve by GUID or Vezne
            if (!savedFisId || savedFisId <= 0) {
                const resolveReq = pool.request();
                resolveReq.input("G_VAL", sql.UniqueIdentifier, guid);
                const resolveRes = await resolveReq.query(`
            SELECT TOP 1 FIS_ID FROM [dbo].[TODVZ_FIS] WITH (NOLOCK) WHERE [GUID] = @G_VAL ORDER BY FIS_ID DESC
          `);
                if (resolveRes.recordset?.length > 0) {
                    savedFisId = Number(resolveRes.recordset[0].FIS_ID);
                }
            }
            if (savedFisId && savedFisId > 0) {
                try {
                    const updReq = pool.request();
                    updReq.input("UPD_ID", sql.Int, savedFisId);
                    updReq.input("U_DERNEK", sql.VarChar(100), (dto.dernekAmaci || "").trim().slice(0, 100) || null);
                    updReq.input("U_YETKILI", sql.VarChar(100), (dto.yetkiliKisi || "").trim().slice(0, 100) || null);
                    updReq.input("U_YETKILI_ID", sql.Int, toValidId(dto.yetkiliKisiId));
                    updReq.input("U_KAYNAK", sql.VarChar(100), (dto.kimlikKaynagi || "").trim().slice(0, 100) || null);
                    updReq.input("U_SIRKET_TURU", sql.TinyInt, (dto.sirketTuru !== undefined && dto.sirketTuru !== null) ? Number(dto.sirketTuru) : null);
                    updReq.input("U_POSTA_KODU", sql.VarChar(20), (dto.postaKodu || "").trim().slice(0, 20) || null);
                    updReq.input("U_ILCE", sql.VarChar(100), (dto.ilce || "").trim().slice(0, 100) || null);
                    updReq.input("U_IL", sql.VarChar(100), (dto.il || "").trim().slice(0, 100) || null);
                    updReq.input("U_GM_NO", sql.VarChar(30), (dto.gmBeyannameNo || "").trim().slice(0, 30) || null);
                    updReq.input("U_GM_TARIH", sql.DateTime, safeDate(dto.gmBeyannameTarih));
                    updReq.input("U_GM_DVZ_SAYI", sql.VarChar(30), (dto.gmDovizSayi || "").trim().slice(0, 30) || null);
                    updReq.input("U_GM_DVZ_TARIH", sql.DateTime, safeDate(dto.gmDovizTarih));
                    updReq.input("U_GM_TYT_SAYI", sql.VarChar(30), (dto.gmTeyitSayi || "").trim().slice(0, 30) || null);
                    updReq.input("U_GM_TYT_TARIH", sql.DateTime, safeDate(dto.gmTeyitTarih));
                    updReq.input("U_GM_FATURA", sql.VarChar(30), (dto.gmFaturaNo || "").trim().slice(0, 30) || null);
                    updReq.input("U_TIP", sql.TinyInt, tip);
                    await updReq.query(`
              UPDATE [dbo].[TODVZ_FIS]
              SET 
                DERNEK_AMACI = COALESCE(@U_DERNEK, DERNEK_AMACI),
                SIRKET_TURU = COALESCE(@U_SIRKET_TURU, SIRKET_TURU),
                YETKILI_KISI_ID = COALESCE(@U_YETKILI_ID, YETKILI_KISI_ID),
                YETKILI_KISI = COALESCE(@U_YETKILI, YETKILI_KISI),
                KIMLIK_KAYNAGI = COALESCE(@U_KAYNAK, KIMLIK_KAYNAGI),
                POSTA_KODU = COALESCE(@U_POSTA_KODU, POSTA_KODU),
                ILCE = COALESCE(@U_ILCE, ILCE),
                IL = COALESCE(@U_IL, IL),
                GM_BEYANNAME_NO = @U_GM_NO,
                GM_BEYANNAME_TARIH = @U_GM_TARIH,
                GM_DOVIZ_SAYI = @U_GM_DVZ_SAYI,
                GM_DOVIZ_TARIH = @U_GM_DVZ_TARIH,
                GM_TEYIT_SAYI = @U_GM_TYT_SAYI,
                GM_TEYIT_TARIH = @U_GM_TYT_TARIH,
                GM_FATURA_NO = @U_GM_FATURA,
                TIP = @U_TIP
              WHERE FIS_ID = @UPD_ID
            `);
                }
                catch (updErr) {
                    logger.warn("TODVZ_FIS supplementary update warning:", updErr);
                }
                // e-Belge Not (F8 Detay; docs/EDOVIZ_SURUM2_YOL_HARITASI.md K8). Alan gönderilmediyse (eski istemci) dokunulmaz,
                // boş gönderildiyse silinir. Kolon göç 036 ile gelir; göç çalışmamış veritabanında sessizce atlanır.
                if (dto.eBelgeNot !== undefined) {
                    try {
                        const notReq = pool.request();
                        notReq.input("NOT_ID", sql.Int, savedFisId);
                        notReq.input("E_BELGE_NOT", sql.NVarChar(500), String(dto.eBelgeNot ?? "").replace(/\s+/g, " ").trim().slice(0, 500) || null);
                        await notReq.query(`
                IF COL_LENGTH('dbo.TODVZ_FIS', 'E_BELGE_NOT') IS NOT NULL
                  EXEC sp_executesql N'UPDATE [dbo].[TODVZ_FIS] SET E_BELGE_NOT = @N WHERE FIS_ID = @I',
                    N'@N NVARCHAR(500), @I INT', @N = @E_BELGE_NOT, @I = @NOT_ID;
              `);
                    }
                    catch (notErr) {
                        logger.warn("TODVZ_FIS e-Belge Not yazılamadı:", notErr);
                    }
                }
                // Para Üstü / Alınan Para (F12 Para Üstü modalı; göç 037)
                if (dto.alinanPara !== undefined || dto.paraUstu !== undefined) {
                    try {
                        const puReq = pool.request();
                        puReq.input("PU_FIS_ID", sql.Int, savedFisId);
                        puReq.input("PU_ALINAN", sql.Decimal(18, 4), parseSafeDecimal(dto.alinanPara, 0));
                        puReq.input("PU_USTU", sql.Decimal(18, 4), parseSafeDecimal(dto.paraUstu, 0));
                        await puReq.query(`
                IF OBJECT_ID('dbo.SODVZ_FIS_PARA_USTU_KAYDET', 'P') IS NOT NULL
                  EXEC [dbo].[SODVZ_FIS_PARA_USTU_KAYDET] @FIS_ID = @PU_FIS_ID, @ALINAN_PARA = @PU_ALINAN, @PARA_USTU = @PU_USTU;
                ELSE IF COL_LENGTH('dbo.TODVZ_FIS', 'ALINAN_PARA') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_FIS', 'PARA_USTU') IS NOT NULL
                  EXEC sp_executesql N'UPDATE [dbo].[TODVZ_FIS] SET ALINAN_PARA = @A, PARA_USTU = @P WHERE FIS_ID = @I',
                    N'@A DECIMAL(18,4), @P DECIMAL(18,4), @I INT', @A = @PU_ALINAN, @P = @PU_USTU, @I = @PU_FIS_ID;
              `);
                    }
                    catch (puErr) {
                        logger.warn("TODVZ_FIS para üstü yazılamadı:", puErr);
                    }
                }
                const isResetNumbers = Boolean(dto?.resetNumbers);
                if (isResetNumbers && savedFisId > 0) {
                    try {
                        await pool.request()
                            .input("RST_FIS_ID", sql.Int, savedFisId)
                            .query(`
                  IF COL_LENGTH('dbo.TODVZ_FIS', 'ETTN') IS NOT NULL
                    EXEC sp_executesql N'UPDATE [dbo].[TODVZ_FIS] SET ETTN = NEWID() WHERE FIS_ID = @I', N'@I INT', @I = @RST_FIS_ID;
                  IF COL_LENGTH('dbo.TODVZ_FIS', 'GUID') IS NOT NULL
                    EXEC sp_executesql N'UPDATE [dbo].[TODVZ_FIS] SET GUID = NEWID() WHERE FIS_ID = @I', N'@I INT', @I = @RST_FIS_ID;
                  IF COL_LENGTH('dbo.TODVZ_FIS_SATIRI', 'E_BELGE_DURUMU') IS NOT NULL
                    EXEC sp_executesql N'UPDATE [dbo].[TODVZ_FIS_SATIRI] SET E_BELGE_DURUMU = 0, E_BELGE_HATA_ACIKLAMASI = NULL WHERE FIS_ID = @I', N'@I INT', @I = @RST_FIS_ID;
                `);
                    }
                    catch (rstErr) {
                        logger.warn("resetNumbers GUID/ETTN güncelleme uyarısı:", rstErr);
                    }
                }
                // Arbitraj Satırları Yönetimi (Müstakil TODVZ_FIS_ARBITRAJ tablosu)
                if (Array.isArray(dto.arbitrajSatirlar)) {
                    try {
                        // Ana fişin mevcut SERI_NO, BELGE_NO, ISTATISTIK_ID, TARIH, VEZNE_ID, TIP, IPTAL bilgilerini oku
                        const mainDocRes = await pool.request()
                            .input("MAIN_FIS_ID", sql.Int, savedFisId)
                            .query(`
                  SELECT TOP 1
                    SERI_NO, BELGE_NO, ISTATISTIK_ID, TARIH,
                    VEZNE_ID, TIP, BANKA_HESABI_ID, ISNULL(IPTAL, 0) AS IPTAL
                  FROM [dbo].[TODVZ_FIS]
                  WHERE FIS_ID = @MAIN_FIS_ID
                `);
                        const mainDocRow = mainDocRes.recordset?.[0];
                        const mainSeriNo = String(mainDocRow?.SERI_NO || "").trim();
                        const mainBelgeNo = String(mainDocRow?.BELGE_NO || "").trim();
                        const mainIstatistikId = mainDocRow?.ISTATISTIK_ID ? Number(mainDocRow.ISTATISTIK_ID) : (dto.istatistikId ? Number(dto.istatistikId) : null);
                        const mainTarih = mainDocRow?.TARIH || dto.tarih || new Date();
                        const mainVezneId = Number(mainDocRow?.VEZNE_ID || dto.vezneId || 0);
                        const mainTip = Number(mainDocRow?.TIP ?? tip) === 1 ? 1 : 0;
                        const mainBankaHesabiId = mainDocRow?.BANKA_HESABI_ID ? Number(mainDocRow.BANKA_HESABI_ID) : null;
                        const isMainIptal = Boolean(mainDocRow?.IPTAL);
                        // Güncelleme durumunda mevcut arbitraj satırlarını oku (seri/belge koruma + eski vezne bakiyesini geri alma)
                        const existingArbBySatir = new Map();
                        const oldArbRowsRes = await pool.request()
                            .input("EX_FIS_ID", sql.Int, savedFisId)
                            .query(`
                  SELECT SATIR_NO, SERI_NO, BELGE_NO, ETTN, ISLEM_YONU, PARA_ID,
                         ISNULL(MIKTAR, 0) AS MIKTAR, ISNULL(TUTAR, 0) AS TUTAR,
                         ISNULL(KOMISYON, 0) AS KOMISYON, ISNULL(BMV, 0) AS BMV, ISNULL(KMV, 0) AS KMV
                  FROM [dbo].[TODVZ_FIS_ARBITRAJ]
                  WHERE FIS_ID = @EX_FIS_ID
                  ORDER BY SATIR_NO ASC
                `);
                        const oldArbRows = oldArbRowsRes.recordset || [];
                        if (!isResetNumbers) {
                            for (const row of oldArbRows) {
                                existingArbBySatir.set(Number(row.SATIR_NO) || 1, {
                                    seriNo: String(row.SERI_NO || "").trim(),
                                    belgeNo: String(row.BELGE_NO || "").trim(),
                                    ettn: String(row.ETTN || "").trim(),
                                });
                            }
                        }
                        // Eski arbitraj satırlarının TODVZ_VEZNE_BAKIYE üzerindeki etkisini geri al (güncelleme / silme durumunda)
                        if (!isMainIptal && mainVezneId > 0 && !mainBankaHesabiId && oldArbRows.length > 0) {
                            const tlParaRes = await pool.request().query(`
                  SELECT TOP 1 PARA_ID FROM [dbo].[TODVZ_PARA] WITH (NOLOCK)
                  WHERE UPPER(LTRIM(RTRIM(ISNULL(KOD, '')))) IN ('TL', 'TRY', 'TRL')
                  ORDER BY CASE WHEN PARA_ID = 1 THEN 0 ELSE 1 END, PARA_ID
                `);
                            const tlParaId = Number(tlParaRes.recordset?.[0]?.PARA_ID || 1);
                            const oldDeltaMap = new Map();
                            for (const oldA of oldArbRows) {
                                const yNorm = String(oldA.ISLEM_YONU || "").trim().toLowerCase();
                                const oldLegTip = yNorm === "satis" ? 1 : yNorm === "alis" ? 0 : (mainTip === 0 ? 1 : 0);
                                const pId = Number(oldA.PARA_ID) || 0;
                                const mik = Number(oldA.MIKTAR) || 0;
                                const tut = Number(oldA.TUTAR) || 0;
                                const masraf = (Number(oldA.KOMISYON) || 0) + (Number(oldA.BMV) || 0) + (Number(oldA.KMV) || 0);
                                const netTl = oldLegTip === 0 ? (tut - masraf) : (tut + masraf);
                                if (pId > 0 && mik !== 0) {
                                    const prevApplied = oldLegTip === 0 ? mik : -mik;
                                    oldDeltaMap.set(pId, (oldDeltaMap.get(pId) || 0) - prevApplied);
                                }
                                if (netTl !== 0) {
                                    const prevTlApplied = oldLegTip === 1 ? netTl : -netTl;
                                    oldDeltaMap.set(tlParaId, (oldDeltaMap.get(tlParaId) || 0) - prevTlApplied);
                                }
                            }
                            for (const [pId, delta] of oldDeltaMap.entries()) {
                                if (Math.abs(delta) <= 0.000001)
                                    continue;
                                await pool.request()
                                    .input("V_ID", sql.Int, mainVezneId)
                                    .input("P_ID", sql.Int, pId)
                                    .input("DELTA", sql.Float, delta)
                                    .query(`
                      UPDATE [dbo].[TODVZ_VEZNE_BAKIYE] SET MIKTAR = ISNULL(MIKTAR, 0) + @DELTA
                      WHERE VEZNE_ID = @V_ID AND PARA_ID = @P_ID;
                      IF @@ROWCOUNT = 0
                        INSERT INTO [dbo].[TODVZ_VEZNE_BAKIYE] (VEZNE_ID, PARA_ID, MIKTAR)
                        VALUES (@V_ID, @P_ID, @DELTA);
                    `);
                            }
                        }
                        // Önce bu fişe ait mevcut arbitraj satırlarını temizle
                        const delArbReq = pool.request();
                        delArbReq.input("DEL_FIS_ID", sql.Int, savedFisId);
                        await delArbReq.query(`DELETE FROM [dbo].[TODVZ_FIS_ARBITRAJ] WHERE FIS_ID = @DEL_FIS_ID`);
                        if (dto.arbitrajSatirlar.length > 0) {
                            const usedSeriNos = new Set();
                            const usedBelgeNos = new Set();
                            if (mainSeriNo)
                                usedSeriNos.add(mainSeriNo.toUpperCase());
                            if (mainBelgeNo)
                                usedBelgeNos.add(mainBelgeNo.toUpperCase());
                            const newDeltaMap = new Map();
                            const tlParaResNew = await pool.request().query(`
                  SELECT TOP 1 PARA_ID FROM [dbo].[TODVZ_PARA] WITH (NOLOCK)
                  WHERE UPPER(LTRIM(RTRIM(ISNULL(KOD, '')))) IN ('TL', 'TRY', 'TRL')
                  ORDER BY CASE WHEN PARA_ID = 1 THEN 0 ELSE 1 END, PARA_ID
                `);
                            const tlParaIdNew = Number(tlParaResNew.recordset?.[0]?.PARA_ID || 1);
                            for (let aIdx = 0; aIdx < dto.arbitrajSatirlar.length; aIdx++) {
                                const a = dto.arbitrajSatirlar[aIdx];
                                const satirNoVal = Number(a.satirNo) || (aIdx + 1);
                                const prevArb = existingArbBySatir.get(satirNoVal);
                                const islemYonuNorm = String(a.islemYonu || (mainTip === 0 ? "satis" : "alis")).trim().toLowerCase();
                                const legTip = islemYonuNorm === "satis" ? 1 : islemYonuNorm === "alis" ? 0 : (mainTip === 0 ? 1 : 0);
                                const requestedSeri = String(a.seriNo || "").trim() || prevArb?.seriNo || "";
                                const requestedBelge = String(a.belgeNo || "").trim() || prevArb?.belgeNo || "";
                                const { seriNo: resolvedSeriNo, belgeNo: resolvedBelgeNo } = await DovizFisSqlRepository.resolveArbitrajDocNumbers(pool, legTip, mainIstatistikId, mainTarih, requestedSeri, requestedBelge, usedSeriNos, usedBelgeNos);
                                if (resolvedSeriNo)
                                    usedSeriNos.add(resolvedSeriNo.toUpperCase());
                                if (resolvedBelgeNo)
                                    usedBelgeNos.add(resolvedBelgeNo.toUpperCase());
                                const resolvedEttn = String(a.ettn || "").trim() || prevArb?.ettn || "";
                                const paraIdVal = Number(a.paraId) || 1;
                                const miktarVal = parseSafeDecimal(a.miktar, 0);
                                const tutarVal = parseSafeDecimal(a.tutar, 0);
                                const komVal = parseSafeDecimal(a.komisyon, 0);
                                const bmvVal = parseSafeDecimal(a.bmv, 0);
                                const kmvVal = parseSafeDecimal(a.kmv, 0);
                                const insArbReq = pool.request();
                                insArbReq.input("FIS_ID", sql.Int, savedFisId);
                                insArbReq.input("SATIR_NO", sql.Int, satirNoVal);
                                insArbReq.input("ISLEM_YONU", sql.VarChar(10), String(a.islemYonu || (legTip === 1 ? "satis" : "alis")).slice(0, 10));
                                insArbReq.input("PARA_ID", sql.Int, paraIdVal);
                                insArbReq.input("PARA_KODU", sql.VarChar(20), (a.kod || a.paraKodu || "").trim().slice(0, 20) || null);
                                insArbReq.input("PARA_ADI", sql.VarChar(100), (a.ad || a.paraAdi || "").trim().slice(0, 100) || null);
                                insArbReq.input("MIKTAR", sql.Decimal(18, 4), miktarVal);
                                insArbReq.input("KUR", sql.Decimal(18, 6), parseSafeDecimal(a.kur, 0));
                                insArbReq.input("TUTAR", sql.Decimal(18, 2), tutarVal);
                                insArbReq.input("KOMISYON_ORANI", sql.Decimal(9, 4), parseSafeDecimal(a.komisyonOrani, 0));
                                insArbReq.input("KOMISYON", sql.Decimal(18, 2), komVal);
                                insArbReq.input("BMV_ORANI", sql.Decimal(9, 4), parseSafeDecimal(a.bmvOrani, 0));
                                insArbReq.input("BMV", sql.Decimal(18, 2), bmvVal);
                                insArbReq.input("KMV_ORANI", sql.Decimal(9, 4), parseSafeDecimal(a.kmvOrani, 0));
                                insArbReq.input("KMV", sql.Decimal(18, 2), kmvVal);
                                insArbReq.input("IS_MADEN", sql.Bit, a.isMaden ? 1 : 0);
                                insArbReq.input("MILYEM", sql.Int, Number(a.milyem) || 1000);
                                insArbReq.input("SERI_NO", sql.VarChar(30), resolvedSeriNo ? resolvedSeriNo.slice(0, 30) : null);
                                insArbReq.input("BELGE_NO", sql.VarChar(50), resolvedBelgeNo ? resolvedBelgeNo.slice(0, 50) : null);
                                insArbReq.input("ETTN", sql.VarChar(50), resolvedEttn ? resolvedEttn.slice(0, 50) : null);
                                insArbReq.input("GIRIS_KOD", sql.VarChar(20), (a.girisKod || "").trim().slice(0, 20) || null);
                                insArbReq.input("GIRIS_MIKTAR", sql.Decimal(18, 4), parseSafeDecimal(a.girisMiktar, 0));
                                insArbReq.input("CIKIS_KOD", sql.VarChar(20), (a.cikisKod || "").trim().slice(0, 20) || null);
                                insArbReq.input("CIKIS_MIKTAR", sql.Decimal(18, 4), parseSafeDecimal(a.cikisMiktar, 0));
                                insArbReq.input("PARITE", sql.Decimal(18, 6), parseSafeDecimal(a.parite, 0));
                                insArbReq.input("HEDEF_TL_TUTAR", sql.Decimal(18, 2), parseSafeDecimal(a.hedefTlTutar, 0));
                                insArbReq.input("CARI_ID", sql.Int, toValidId(a.cariId));
                                insArbReq.input("CARI_KODU", sql.VarChar(50), (a.cariKodu || "").trim().slice(0, 50) || null);
                                insArbReq.input("CARI_UNVAN", sql.VarChar(250), (a.cariUnvan || "").trim().slice(0, 250) || null);
                                insArbReq.input("VKN_TCKN", sql.VarChar(50), (a.vknTckn || "").trim().slice(0, 50) || null);
                                insArbReq.input("ISTATISTIK_KODU", sql.VarChar(50), (a.istatistikKodu || "").trim().slice(0, 50) || null);
                                insArbReq.input("DETAY_JSON", sql.NVarChar(sql.MAX), a.detay ? JSON.stringify(a.detay) : null);
                                await insArbReq.query(`
                    INSERT INTO [dbo].[TODVZ_FIS_ARBITRAJ] (
                      FIS_ID, SATIR_NO, ISLEM_YONU, PARA_ID, PARA_KODU, PARA_ADI,
                      MIKTAR, KUR, TUTAR, KOMISYON_ORANI, KOMISYON, BMV_ORANI, BMV,
                      KMV_ORANI, KMV, IS_MADEN, MILYEM, SERI_NO, BELGE_NO, ETTN,
                      GIRIS_KOD, GIRIS_MIKTAR, CIKIS_KOD, CIKIS_MIKTAR, PARITE,
                      HEDEF_TL_TUTAR, CARI_ID, CARI_KODU, CARI_UNVAN, VKN_TCKN,
                      ISTATISTIK_KODU, DETAY_JSON, EKLEME_ZAMANI, GUNCELLEME_ZAMANI
                    ) VALUES (
                      @FIS_ID, @SATIR_NO, @ISLEM_YONU, @PARA_ID, @PARA_KODU, @PARA_ADI,
                      @MIKTAR, @KUR, @TUTAR, @KOMISYON_ORANI, @KOMISYON, @BMV_ORANI, @BMV,
                      @KMV_ORANI, @KMV, @IS_MADEN, @MILYEM, @SERI_NO, @BELGE_NO, @ETTN,
                      @GIRIS_KOD, @GIRIS_MIKTAR, @CIKIS_KOD, @CIKIS_MIKTAR, @PARITE,
                      @HEDEF_TL_TUTAR, @CARI_ID, @CARI_KODU, @CARI_UNVAN, @VKN_TCKN,
                      @ISTATISTIK_KODU, @DETAY_JSON, GETDATE(), GETDATE()
                    )
                  `);
                                // Yeni arbitraj satırının vezne bakiye etkisini biriktir (Alış: +döviz / -TL, Satış: -döviz / +TL)
                                if (!isMainIptal && mainVezneId > 0 && !mainBankaHesabiId) {
                                    const masrafVal = komVal + bmvVal + kmvVal;
                                    const netTlVal = legTip === 0 ? (tutarVal - masrafVal) : (tutarVal + masrafVal);
                                    if (paraIdVal > 0 && miktarVal !== 0) {
                                        const currDelta = legTip === 0 ? miktarVal : -miktarVal;
                                        newDeltaMap.set(paraIdVal, (newDeltaMap.get(paraIdVal) || 0) + currDelta);
                                    }
                                    if (netTlVal !== 0) {
                                        const tlDelta = legTip === 1 ? netTlVal : -netTlVal;
                                        newDeltaMap.set(tlParaIdNew, (newDeltaMap.get(tlParaIdNew) || 0) + tlDelta);
                                    }
                                }
                            }
                            // Yeni arbitraj satırlarının etkisini TODVZ_VEZNE_BAKIYE tablosuna işle (Ö- Vezne İzleme)
                            if (!isMainIptal && mainVezneId > 0 && !mainBankaHesabiId && newDeltaMap.size > 0) {
                                for (const [pId, delta] of newDeltaMap.entries()) {
                                    if (Math.abs(delta) <= 0.000001)
                                        continue;
                                    await pool.request()
                                        .input("V_ID", sql.Int, mainVezneId)
                                        .input("P_ID", sql.Int, pId)
                                        .input("DELTA", sql.Float, delta)
                                        .query(`
                        UPDATE [dbo].[TODVZ_VEZNE_BAKIYE] SET MIKTAR = ISNULL(MIKTAR, 0) + @DELTA
                        WHERE VEZNE_ID = @V_ID AND PARA_ID = @P_ID;
                        IF @@ROWCOUNT = 0
                          INSERT INTO [dbo].[TODVZ_VEZNE_BAKIYE] (VEZNE_ID, PARA_ID, MIKTAR)
                          VALUES (@V_ID, @P_ID, @DELTA);
                      `);
                                }
                            }
                            // Fişi IS_ARBITRAJ = 1 olarak güncelle
                            await pool.request().input("ARB_FIS_ID", sql.Int, savedFisId).query(`
                  UPDATE [dbo].[TODVZ_FIS]
                  SET IS_ARBITRAJ = 1
                  WHERE FIS_ID = @ARB_FIS_ID
                `);
                        }
                    }
                    catch (arbErr) {
                        logger.warn("TODVZ_FIS_ARBITRAJ kayıt hatası / uyarısı:", arbErr);
                    }
                }
            }
        }
        catch (err) {
            const precedingMsgs = Array.isArray(err?.precedingErrors)
                ? err.precedingErrors.map((p) => p?.message).filter(Boolean).join(" | ")
                : "";
            const rawMsg = [err?.message, err?.originalError?.message, precedingMsgs, String(err)].filter(Boolean).join(" - ");
            logger.error("SODVZ_FIS_KAYDET execution error details:", {
                message: err?.message,
                precedingMsgs,
                original: err?.originalError?.message,
                rawMsg,
            });
            if (rawMsg.includes("has changed since it was compiled") && !dto.__recompiled) {
                logger.warn("SODVZ_FIS_KAYDET derleme uyumsuzluğu algılandı, sp_recompile çalıştırılıp yeniden deneniyor...");
                try {
                    await pool.request().query("EXEC sp_recompile 'SODVZ_FIS_KAYDET';");
                }
                catch { }
                dto.__recompiled = true;
                return this.saveViaProcedure(dto, dbContext);
            }
            let userFriendlyMsg = err?.message || "Fiş kaydedilemedi.";
            if (precedingMsgs.includes("FOREIGN KEY") || rawMsg.includes("FOREIGN KEY")) {
                logger.error("SODVZ_FIS_KAYDET foreign key constraint violation details:", { rawMsg, precedingMsgs });
                if (rawMsg.includes("CARI_KART") || rawMsg.includes("BORCLU") || rawMsg.includes("ALACAKLI")) {
                    userFriendlyMsg = "Seçilen cari kart sistemde bulunamadı. Lütfen geçerli bir cari kart seçiniz veya boş bırakınız.";
                }
                else if (rawMsg.includes("VEZNE")) {
                    userFriendlyMsg = "Seçilen vezne sistemde tanımlı değil veya bu vezneye yetkiniz bulunmuyor.";
                }
                else if (rawMsg.includes("PARA")) {
                    userFriendlyMsg = "Seçilen döviz cinsi sistemde tanımlı değil. Lütfen geçerli bir para birimi seçiniz.";
                }
                else if (rawMsg.includes("ULKE") || rawMsg.includes("UYRUK")) {
                    userFriendlyMsg = "Seçilen ülke veya uyruk tanımı sistemde bulunamadı.";
                }
                else {
                    userFriendlyMsg = `Veritabanı ilişkisel kural hatası: ${precedingMsgs || err?.message || rawMsg}`;
                }
            }
            else if (rawMsg.includes("Cannot insert the value NULL") || rawMsg.includes("zorunlu")) {
                userFriendlyMsg = "Fiş kaydedilirken doldurulması zorunlu alanlardan biri eksik bırakıldı. Lütfen zorunlu alanları (Vezne, Tarih, Miktar, Kur) kontrol ediniz.";
            }
            else if (rawMsg.includes("out-of-range") || rawMsg.includes("converting date")) {
                userFriendlyMsg = "Girilen tarih veya saat formatı geçersiz. Lütfen geçerli bir gün/ay/yıl giriniz.";
            }
            else if (rawMsg.includes("string or binary data would be truncated")) {
                userFriendlyMsg = "Girilen metin alanlarından biri (Seri No, Belge No, Ünvan veya Adres) izin verilen maksimum karakter sınırını aşıyor.";
            }
            else if (rawMsg.includes("Numeratör bitiş sayısını geçmiş")) {
                userFriendlyMsg = "Vezne numeratör serisi dolmuştur. Lütfen Numaratör Tanımları menüsünden yeni bir seri aralığı belirleyiniz.";
            }
            else if (rawMsg.includes("bu seri no daha önce kaydedilmiş")) {
                userFriendlyMsg = "Girilen Seri No sistemde zaten kayıtlıdır. Lütfen farklı bir Seri No giriniz veya boş bırakarak sistemin otomatik numara vermesini sağlayınız.";
            }
            else if (rawMsg.includes("Seri noyu boş geçemezsiniz")) {
                userFriendlyMsg = "Fiş Seri Numarası boş bırakılamaz. Lütfen geçerli bir seri no giriniz.";
            }
            else if (rawMsg.includes("Onaylanmış hesap dönemine")) {
                userFriendlyMsg = "Onaylanmış hesap dönemine ait fiş kaydı veya güncellemesi yapılamaz. Lütfen güncel döneme ait bir tarih giriniz.";
            }
            else if (rawMsg.includes("Cari bakiye sınırı aşıldı")) {
                userFriendlyMsg = "Seçilen cari hesabın risk veya bakiye limiti aşıldığı için işlem tamamlanamadı.";
            }
            else if (rawMsg.includes("GİB e gönderilen fişleri değiştiremezsiniz")) {
                userFriendlyMsg = "GİB e (Gelir İdaresi Başkanlığı) gönderilmiş e-döviz fişleri üzerinde değişiklik yapılamaz.";
            }
            else if (rawMsg.includes("Vergi kimlik") || rawMsg.includes("Kimlik no") || rawMsg.includes("VERGI_SINIR")) {
                userFriendlyMsg = "Yasal vergi ve kimlik sınırları gereği müşteri ünvanı, vergi kimlik / TC kimlik numarası ve adres bilgilerinin eksiksiz girilmesi gerekmektedir.";
            }
            else if (rawMsg.includes("Invalid object name '#TODVZ_ISKELE_FIS_SATIRI'") || rawMsg.includes("TODVZ_ISKELE_FIS_SATIRI")) {
                userFriendlyMsg = "Fiş satırları geçici tablosu oluşturulurken bir hata oluştu. Lütfen tekrar deneyiniz.";
            }
            else if (rawMsg.includes("60238")) {
                userFriendlyMsg = "Kayıt işlemi veritabanı kuralları gereği geri alındı. Lütfen vezne yetkinizi, seçilen carinin risk limitini ve hesap dönemini kontrol ediniz.";
            }
            else if (rawMsg.includes("Fiş kaydedilemedi")) {
                userFriendlyMsg = "Fiş kaydedilemedi. Lütfen vezne, işlem tarihi, döviz kurları ve cari kart bilgilerini kontrol ediniz.";
            }
            throw ApiError.badRequest(userFriendlyMsg);
        }
        const savedRecord = await DovizFisSqlRepository.findById(savedFisId, dbContext);
        if (!savedRecord) {
            throw ApiError.notFound("Kaydedilen döviz fişi bulunamadı.");
        }
        return savedRecord;
    }
    /**
     * Fiş GİB'e gönderilmiş mi: Kaynak ekranındaki "Gönderildi" ile aynı kural — e-Belge giden kaydı (99:<fisId>:...) gönderilmiş
     * ya da sonucu beklenen (kuyrukta) olan fiş. Eski satır alanı E_BELGE_DURUMU tek başına gönderildi sayılmaz (ekranda "Kontrol gerekli").
     */
    static async gibeGonderildiMi(pool, id) {
        return gibeGonderildiMi(pool, EVRAK_TURU_DOVIZ, id);
    }
    /**
     * Get single Döviz Fişi by ID with lines
     */
    static async findById(id, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        await DovizFisSqlRepository.ensureTablesAndProceduresExist(pool);
        const fisRes = await pool.request().input("ID", sql.Int, id).query(`
      SELECT 
        F.*,
        V.KOD AS VEZNE_KOD, V.AD AS VEZNE_AD,
        C.KOD AS CARI_KOD, C.AD AS CARI_AD,
        IST.KOD AS ISTATISTIK_KOD
      FROM [dbo].[TODVZ_FIS] F
      LEFT JOIN [dbo].[TODVZ_VEZNE] V ON V.VEZNE_ID = F.VEZNE_ID
      LEFT JOIN [dbo].[TODVZ_CARI_KART] C ON C.CARI_KART_ID = F.CARI_KART_ID
      LEFT JOIN [dbo].[TODVZ_ISTATISTIK] IST ON IST.ISTATISTIK_ID = F.ISTATISTIK_ID
      WHERE F.FIS_ID = @ID
    `);
        if (!fisRes.recordset || fisRes.recordset.length === 0) {
            return null;
        }
        const row = fisRes.recordset[0];
        const satirlarRes = await pool.request().input("FIS_ID", sql.Int, id).query(`
      SELECT 
        S.*,
        P.KOD AS PARA_KOD, P.AD AS PARA_AD, P.HAS_ORANI
      FROM [dbo].[TODVZ_FIS_SATIRI] S
      LEFT JOIN [dbo].[TODVZ_PARA] P ON P.PARA_ID = S.PARA_ID
      WHERE S.FIS_ID = @FIS_ID
      ORDER BY S.SATIR_NO ASC
    `);
        // Arbitraj Satırları (TODVZ_FIS_ARBITRAJ)
        const arbitrajSatirlarRes = await pool.request().input("FIS_ID", sql.Int, id).query(`
      SELECT 
        A.*,
        P.KOD AS PARA_KOD, P.AD AS PARA_AD
      FROM [dbo].[TODVZ_FIS_ARBITRAJ] A
      LEFT JOIN [dbo].[TODVZ_PARA] P ON P.PARA_ID = A.PARA_ID
      WHERE A.FIS_ID = @FIS_ID
      ORDER BY A.SATIR_NO ASC
    `);
        const arbitrajSatirlar = (arbitrajSatirlarRes.recordset || []).map((a) => ({
            arbitrajId: Number(a.ARBITRAJ_ID),
            fisId: Number(a.FIS_ID),
            satirNo: Number(a.SATIR_NO) || 1,
            islemYonu: (a.ISLEM_YONU || "satis").trim(),
            paraId: Number(a.PARA_ID) || 1,
            paraKodu: (a.PARA_KODU || a.PARA_KOD || "").trim().toUpperCase(),
            paraAdi: (a.PARA_ADI || a.PARA_AD || "").trim(),
            miktar: Number(a.MIKTAR) || 0,
            kur: Number(a.KUR) || 0,
            tutar: Number(a.TUTAR) || 0,
            komisyonOrani: Number(a.KOMISYON_ORANI) || 0,
            komisyon: Number(a.KOMISYON) || 0,
            bmvOrani: Number(a.BMV_ORANI) || 0,
            bmv: Number(a.BMV) || 0,
            kmvOrani: Number(a.KMV_ORANI) || 0,
            kmv: Number(a.KMV) || 0,
            isMaden: Boolean(a.IS_MADEN),
            milyem: Number(a.MILYEM) || 1000,
            seriNo: a.SERI_NO || "",
            belgeNo: a.BELGE_NO || "",
            ettn: a.ETTN || "",
            girisKod: a.GIRIS_KOD || "",
            girisMiktar: Number(a.GIRIS_MIKTAR) || 0,
            cikisKod: a.CIKIS_KOD || "",
            cikisMiktar: Number(a.CIKIS_MIKTAR) || 0,
            parite: Number(a.PARITE) || 0,
            hedefTlTutar: Number(a.HEDEF_TL_TUTAR) || 0,
            cariId: a.CARI_ID || null,
            cariKodu: a.CARI_KODU || "",
            cariUnvan: a.CARI_UNVAN || "",
            vknTckn: a.VKN_TCKN || "",
            istatistikKodu: a.ISTATISTIK_KODU || "",
            detay: a.DETAY_JSON ? (() => { try {
                return JSON.parse(a.DETAY_JSON);
            }
            catch {
                return null;
            } })() : null,
        }));
        const satirlar = (satirlarRes.recordset || []).map((s) => {
            let bmvOrani = parseFloat((Number(s.BMV_ORANI) || 0).toFixed(4));
            let bmv = parseFloat((Number(s.BMV) || 0).toFixed(2));
            let kmvOrani = parseFloat((Number(s.KMV_ORANI) || 0).toFixed(4));
            let kmv = parseFloat((Number(s.KMV) || 0).toFixed(2));
            // SATIŞ fişinde (tip === 1) eski kayıtlarda KMV yerine BMV'ye yazılmışsa KMV'ye aktar (kolon kaymasını engelle)
            const tipVal = Number(row.TIP) || 0;
            if (tipVal === 1 && kmv === 0 && kmvOrani === 0 && bmv > 0) {
                kmv = bmv;
                kmvOrani = bmvOrani || 0.2;
                bmv = 0;
                bmvOrani = 0;
            }
            else if (tipVal === 0) {
                // ALIŞ fişinde KMV ve BMV YOKTUR! Sadece komisyon vardır!
                bmv = 0;
                bmvOrani = 0;
                kmv = 0;
                kmvOrani = 0;
            }
            return {
                satirNo: Number(s.SATIR_NO) || 1,
                paraId: Number(s.PARA_ID),
                paraKodu: (s.PARA_KOD || "").trim().toUpperCase(),
                paraAdi: (s.PARA_AD || "").trim(),
                miktar: Number(s.MIKTAR) || 0,
                kur: Number(s.KUR) || 1.0,
                iscilik: Number(s.ISCILIK) || 0,
                giseKuru: Number(s.GISE_KURU) || 1.0,
                tutar: Number(s.TUTAR) || 0,
                komisyonOrani: Number(s.KOMISYON_ORANI) || 0,
                komisyon: Number(s.KOMISYON) || 0,
                bmvOrani,
                bmv,
                kmvOrani,
                kmv,
                kdvOrani: Number(s.KDV_ORANI) || 0,
                kdv: Number(s.KDV) || 0,
                bankaHesabiId: s.BANKA_HESABI_ID || null,
                seriNo: s.SERI_NO || "",
                belgeNo: s.BELGE_NO || "",
                ettn: s.ETTN ? String(s.ETTN).trim() : undefined,
            };
        });
        const tip = Number(row.TIP) || 0;
        const bsmvSum = satirlar.reduce((acc, cur) => acc + cur.bmv, 0);
        const formatDbDate = (d) => {
            if (!d)
                return null;
            const dt = new Date(d);
            if (isNaN(dt.getTime()))
                return null;
            const y = dt.getFullYear();
            if (y <= 1900 || y > 9999)
                return null;
            return dt.toISOString().split("T")[0];
        };
        return {
            fisId: Number(row.FIS_ID),
            vezneId: Number(row.VEZNE_ID) || 1,
            vezneKod: (row.VEZNE_KOD || "00").trim(),
            vezneAd: (row.VEZNE_AD || "Ana kasa").trim(),
            tip,
            tipLabel: tip === 1 ? "Satış" : "Alış",
            tarih: row.TARIH ? new Date(row.TARIH).toISOString().split("T")[0] : "",
            zaman: row.ZAMAN ? new Date(row.ZAMAN).toLocaleTimeString("tr-TR") : "",
            seriNo: (row.SERI_NO || "").trim(),
            belgeNo: (row.BELGE_NO || "").trim(),
            gelisNedeni: (row.GELIS_NEDENI || "").trim(),
            kurTuru: Number(row.KUR_TURU) || 0,
            kurTuruLabel: (Number(row.KUR_TURU) || 0) === 0 ? "Efektif" : "Döviz",
            istatistikId: row.ISTATISTIK_ID || null,
            istatistikKodu: (row.ISTATISTIK_KOD || row.ISTATISTIK_KODU || "").trim(),
            cariKartId: row.CARI_KART_ID || null,
            cariKod: (row.CARI_KOD || "").trim(),
            unvan: (row.UNVAN || row.CARI_AD || "İSİM BEYAN EDİLMEMİŞTİR").trim(),
            kisilikTipi: Number(row.KISILIK_TIPI) || 0,
            uyrukId: row.UYRUK_ID || null,
            ulkeId: row.ULKE_ID || null,
            pasaportNo: row.PASAPORT_NO || "",
            hukukiYapiId: row.HUKUKI_YAPI_ID || null,
            vergiDairesiId: row.VERGI_DAIRESI_ID || null,
            vergiKimlikNo: row.VERGI_KIMLIK_NO || "",
            babaAdi: row.BABA_ADI || "",
            adres: row.ADRES || "",
            ilceId: row.ILCE_ID || null,
            ilce: (row.ILCE || "").trim(),
            postaKoduId: row.POSTA_KODU_ID || null,
            postaKodu: (row.POSTA_KODU || (row.POSTA_KODU_ID ? String(row.POSTA_KODU_ID) : "")).trim(),
            ilId: row.IL_ID || null,
            il: (row.IL || "").trim(),
            vekilTuru: row.VEKIL_TURU ?? 0,
            vekilKisilikTipi: row.VEKIL_KISILIK_TIPI ?? 0,
            vekilAdi: row.VEKIL_ADI || "",
            vekilKimlikNo: row.VEKIL_KIMLIK_NO || "",
            bankaHesabiId: row.BANKA_HESABI_ID || null,
            kmvUygulamaSekli: row.KMV_UYGULAMA_SEKLI ?? 0,
            eposta: row.EPOSTA || "",
            merkezUsdKuru: Number(row.MERKEZ_USD_KURU) || 1.0,
            giseUsdKuru: Number(row.GISE_USD_KURU) || 1.0,
            gmBeyannameTarih: formatDbDate(row.GM_BEYANNAME_TARIH),
            gmBeyannameNo: row.GM_BEYANNAME_NO || "",
            gmDovizTarih: formatDbDate(row.GM_DOVIZ_TARIH),
            gmDovizSayi: row.GM_DOVIZ_SAYI || "",
            gmTeyitTarih: formatDbDate(row.GM_TEYIT_TARIH),
            gmTeyitSayi: row.GM_TEYIT_SAYI || "",
            gmFaturaNo: row.GM_FATURA_NO || "",
            arbitrajId: row.ARBITRAJ_ID || null,
            isArbitraj: Boolean(row.IS_ARBITRAJ || (row.GELIS_NEDENI && String(row.GELIS_NEDENI).toLowerCase().includes("arbitraj")) || (row.ARBITRAJ_ID && Number(row.ARBITRAJ_ID) > 0) || arbitrajSatirlar.length > 0),
            telefonNo: row.TELEFON_NO || "",
            cinsiyet: (row.CINSIYET || "").trim(),
            meslekUnvani: (row.MESLEK_UNVANI || "").trim(),
            calistigiKurum: (row.CALISTIGI_KURUM || "").trim(),
            meslekId: row.MESLEK_ID || null,
            dogumTarihi: formatDbDate(row.DOGUM_TARIHI),
            dogumYeri: row.DOGUM_YERI || "",
            kimlikSeriNo: row.KIMLIK_SERI_NO || "",
            anneAdi: row.ANNE_ADI || "",
            sirketTuru: row.SIRKET_TURU ?? null,
            dernekAmaci: row.DERNEK_AMACI || "",
            eBelgeNot: row.E_BELGE_NOT || "",
            yetkiliKisi: row.YETKILI_KISI || "",
            yetkiliKisiId: row.YETKILI_KISI_ID || null,
            kimlikKaynagi: row.KIMLIK_KAYNAGI || "",
            kimlikGecerlilikTarihi: formatDbDate(row.KIMLIK_GECERLILIK_TARIHI),
            kimlikBelgeTuru: row.KIMLIK_BELGE_TURU ?? 0,
            kimlikDegistirmeNedeni: row.KIMLIK_DEGISTIRME_NEDENI || null,
            kimlikBelgeData: row.KIMLIK_BELGE_DATA
                ? `data:${row.KIMLIK_BELGE_MIME || "application/octet-stream"};base64,${Buffer.isBuffer(row.KIMLIK_BELGE_DATA)
                    ? row.KIMLIK_BELGE_DATA.toString("base64")
                    : Buffer.from(row.KIMLIK_BELGE_DATA).toString("base64")}`
                : null,
            kimlikBelgeMime: row.KIMLIK_BELGE_MIME || null,
            kimlikBelgeDosyaAdi: row.KIMLIK_BELGE_DOSYA_ADI || null,
            toplamTutar: Number(row.TOPLAM_TUTAR) || 0,
            yuvarlama: Number(row.YUVARLAMA) || 0,
            odemeTutari: Number(row.ODEME_TUTARI) || 0,
            alinanPara: Number(row.ALINAN_PARA) || 0,
            paraUstu: Number(row.PARA_USTU) || 0,
            bankaAciklama: row.BANKA_ACIKLAMA ? String(row.BANKA_ACIKLAMA).trim() : null,
            bsmvTutar: bsmvSum,
            iptal: Boolean(row.IPTAL),
            // Durum okunamazsa fiş yine açılır, gönderilmiş sayılır (silme yolu ayrıca durur) (ortak alan denetimi 19.11.2026, #50)
            gibeGonderildi: await DovizFisSqlRepository.gibeGonderildiMi(pool, id).catch(() => true),
            iptalTarihi: row.IPTAL_TARIHI ? new Date(row.IPTAL_TARIHI).toISOString() : null,
            kullaniciId: Number(row.KULLANICI_ID || row.EKLEYEN_ID || 0),
            ekleyenId: Number(row.EKLEYEN_ID || row.KULLANICI_ID || 1),
            eklemeZamani: row.EKLEME_ZAMANI ? new Date(row.EKLEME_ZAMANI).toISOString() : "",
            guncelleyenId: Number(row.GUNCELLEYEN_ID) || 1,
            guncellemeZamani: row.GUNCELLEME_ZAMANI ? new Date(row.GUNCELLEME_ZAMANI).toISOString() : "",
            satirlar,
            arbitrajSatirlar,
        };
    }
    /**
     * Find all Döviz Fişi with search / filter
     */
    static async findAll(filter, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        await DovizFisSqlRepository.ensureTablesAndProceduresExist(pool);
        const durbunVar = durbunFiltresiVar(filter?.durbun);
        const limit = Math.max(1, Math.min(5000, Math.trunc(Number(filter?.limit)) || 100));
        const req = pool.request();
        let query = `
      SELECT TOP (${limit})
        F.FIS_ID AS fisId,
        F.ARBITRAJ_ROW_ID AS arbitrajRowId,
        F.IS_ARBITRAJ_LEG AS isArbitrajLeg,
        F.TIP AS tip,
        CASE WHEN F.TIP = 1 THEN 'Satış' ELSE 'Alış' END AS tipLabel,
        F.TARIH AS tarih,
        F.SERI_NO AS seriNo,
        F.BELGE_NO AS belgeNo,
        F.UNVAN AS unvan,
        F.VERGI_KIMLIK_NO AS vergiKimlikNo,
        F.TOPLAM_TUTAR AS toplamTutar,
        F.ODEME_TUTARI AS odemeTutari,
        F.IPTAL AS iptal,
        V.KOD AS vezneKod,
        V.AD AS vezneAd,
        F.VEZNE_ID AS vezneId,
        F.ARBITRAJ_ID AS arbitrajId,
        F.IS_ARBITRAJ AS isArbitraj,
        F.GELIS_NEDENI AS gelisNedeni,
        ISNULL(F.EKLEYEN_ID, 0) AS kullaniciId,
        ISNULL(F.EKLEYEN_ID, 0) AS ekleyenId,
        F.SATIR_SAYISI AS satirSayisi,
        COALESCE(F.GUNCELLEME_ZAMANI, F.EKLEME_ZAMANI, F.TARIH) AS siralama
      FROM (
        SELECT
          B.FIS_ID,
          0 AS ARBITRAJ_ROW_ID,
          0 AS IS_ARBITRAJ_LEG,
          CAST(NULL AS INT) AS PARA_ID_ARBITRAJ,
          B.TIP,
          B.TARIH,
          B.SERI_NO,
          B.BELGE_NO,
          B.UNVAN,
          B.VERGI_KIMLIK_NO,
          B.PASAPORT_NO,
          B.CARI_KART_ID,
          B.TOPLAM_TUTAR,
          B.ODEME_TUTARI,
          B.IPTAL,
          B.VEZNE_ID,
          B.ARBITRAJ_ID,
          CASE WHEN B.IS_ARBITRAJ = 1 OR B.GELIS_NEDENI LIKE '%Arbitraj%' OR (B.ARBITRAJ_ID IS NOT NULL AND B.ARBITRAJ_ID > 0) OR EXISTS (SELECT 1 FROM [dbo].[TODVZ_FIS_ARBITRAJ] AX WHERE AX.FIS_ID = B.FIS_ID) THEN 1 ELSE 0 END AS IS_ARBITRAJ,
          B.GELIS_NEDENI,
          B.EKLEYEN_ID,
          B.EKLEME_ZAMANI,
          B.GUNCELLEME_ZAMANI,
          (SELECT COUNT(*) FROM [dbo].[TODVZ_FIS_SATIRI] S WHERE S.FIS_ID = B.FIS_ID) AS SATIR_SAYISI
        FROM [dbo].[TODVZ_FIS] B

        UNION ALL

        SELECT
          B.FIS_ID,
          A.ARBITRAJ_ID AS ARBITRAJ_ROW_ID,
          1 AS IS_ARBITRAJ_LEG,
          A.PARA_ID AS PARA_ID_ARBITRAJ,
          CAST(
            CASE
              WHEN LOWER(LTRIM(RTRIM(ISNULL(A.ISLEM_YONU, '')))) = 'alis' THEN 0
              WHEN LOWER(LTRIM(RTRIM(ISNULL(A.ISLEM_YONU, '')))) = 'satis' THEN 1
              ELSE CASE WHEN B.TIP = 0 THEN 1 ELSE 0 END
            END AS TINYINT
          ) AS TIP,
          B.TARIH,
          CASE
            WHEN NULLIF(LTRIM(RTRIM(A.SERI_NO)), '') IS NOT NULL
              AND LTRIM(RTRIM(A.SERI_NO)) <> LTRIM(RTRIM(ISNULL(B.SERI_NO, '')))
              THEN LTRIM(RTRIM(A.SERI_NO))
            ELSE NULL
          END AS SERI_NO,
          CASE
            WHEN NULLIF(LTRIM(RTRIM(A.BELGE_NO)), '') IS NOT NULL
              AND LTRIM(RTRIM(A.BELGE_NO)) <> LTRIM(RTRIM(ISNULL(B.BELGE_NO, '')))
              THEN LTRIM(RTRIM(A.BELGE_NO))
            ELSE NULL
          END AS BELGE_NO,
          COALESCE(NULLIF(LTRIM(RTRIM(A.CARI_UNVAN)), ''), B.UNVAN) AS UNVAN,
          COALESCE(NULLIF(LTRIM(RTRIM(A.VKN_TCKN)), ''), B.VERGI_KIMLIK_NO) AS VERGI_KIMLIK_NO,
          B.PASAPORT_NO,
          COALESCE(A.CARI_ID, B.CARI_KART_ID) AS CARI_KART_ID,
          CASE WHEN ISNULL(A.HEDEF_TL_TUTAR, 0) > 0 THEN A.HEDEF_TL_TUTAR WHEN ISNULL(A.TUTAR, 0) > 0 THEN A.TUTAR ELSE B.TOPLAM_TUTAR END AS TOPLAM_TUTAR,
          CASE WHEN ISNULL(A.HEDEF_TL_TUTAR, 0) > 0 THEN A.HEDEF_TL_TUTAR WHEN ISNULL(A.TUTAR, 0) > 0 THEN A.TUTAR ELSE B.ODEME_TUTARI END AS ODEME_TUTARI,
          B.IPTAL,
          B.VEZNE_ID,
          B.ARBITRAJ_ID,
          1 AS IS_ARBITRAJ,
          B.GELIS_NEDENI,
          B.EKLEYEN_ID,
          B.EKLEME_ZAMANI,
          B.GUNCELLEME_ZAMANI,
          1 AS SATIR_SAYISI
        FROM [dbo].[TODVZ_FIS_ARBITRAJ] A
        INNER JOIN [dbo].[TODVZ_FIS] B ON B.FIS_ID = A.FIS_ID
      ) F
      LEFT JOIN [dbo].[TODVZ_VEZNE] V ON V.VEZNE_ID = F.VEZNE_ID
      WHERE 1 = 1
    `;
        if (filter?.isArbitraj === false) {
            query += ` AND (F.IS_ARBITRAJ = 0 OR F.IS_ARBITRAJ IS NULL) AND (F.GELIS_NEDENI IS NULL OR F.GELIS_NEDENI NOT LIKE '%Arbitraj%')`;
        }
        else if (filter?.isArbitraj === true) {
            query += ` AND (F.IS_ARBITRAJ = 1 OR F.GELIS_NEDENI LIKE '%Arbitraj%')`;
        }
        if (filter?.tip !== undefined && !isNaN(filter.tip)) {
            query += ` AND F.TIP = @TIP`;
            req.input("TIP", sql.TinyInt, filter.tip);
        }
        if (filter?.vezneId) {
            query += ` AND F.VEZNE_ID = @VEZNE_ID`;
            req.input("VEZNE_ID", sql.Int, filter.vezneId);
        }
        if (filter?.search) {
            const term = `%${filter.search.trim()}%`;
            query += ` AND (F.SERI_NO LIKE @SEARCH OR F.BELGE_NO LIKE @SEARCH OR F.UNVAN LIKE @SEARCH OR F.VERGI_KIMLIK_NO LIKE @SEARCH)`;
            req.input("SEARCH", sql.VarChar(100), term);
        }
        // Kullanıcının işlem gösterme sınırı (docs/YETKI_VE_VEZNE_YOL_HARITASI.md §4.2)
        if (filter?.baslangic) {
            query += ` AND F.TARIH >= CAST(@BAS AS date)`;
            req.input("BAS", sql.VarChar(10), filter.baslangic);
        }
        if (filter?.onlyOwnRecords && filter?.userId) {
            query += ` AND (F.EKLEYEN_ID = @userId OR (@userVezneId > 0 AND F.VEZNE_ID = @userVezneId))`;
            req.input("userId", sql.Int, filter.userId);
            req.input("userVezneId", sql.Int, filter.userVezneId || 0);
        }
        // Dürbün gelişmiş filtresi (docs/FIS_TARIH_VE_DURBUN_YOL_HARITASI.md D1–D4, §5)
        if (durbunVar) {
            const k = fisDurbunKosullari(filter?.durbun, DOVIZ_DURBUN_KOLONLARI);
            query += k.sql;
            durbunParametreleriniBagla(req, k.parametreler);
        }
        // En yeni N fiş, ekrandaki ileri/geri sırası için eskiden yeniye (önceden TOP + ASC en ESKİ N fişi getiriyordu;
        // çok fişli firmada son fişler düzeltme listesinde görünmüyordu). Dürbünde sınır fiş tarihine göre kesilir.
        query += durbunVar
            ? ` ORDER BY F.TARIH DESC, F.FIS_ID DESC, F.IS_ARBITRAJ_LEG ASC`
            : ` ORDER BY COALESCE(F.GUNCELLEME_ZAMANI, F.EKLEME_ZAMANI, F.TARIH) DESC, F.FIS_ID DESC, F.IS_ARBITRAJ_LEG ASC`;
        query = `SELECT * FROM (${query}) X ORDER BY X.siralama ASC, X.fisId ASC, X.isArbitrajLeg ASC`;
        const result = await req.query(query);
        return result.recordset || [];
    }
    /**
    /**
     * Cancel Döviz Fişi (sets IPTAL = 1, IPTAL_TARIHI = GETDATE(), reverses TODVZ_VEZNE_BAKIYE)
     * Döviz fişleri silinmez, iptal edilir.
     */
    static async iptalEt(id, dbContext, kullaniciId = 1) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        const existingRes = await pool
            .request()
            .input("ID", sql.Int, id)
            .query(`
        SELECT TOP 1
          FIS_ID,
          ISNULL(IPTAL, 0) AS IPTAL,
          RTRIM(ISNULL(SERI_NO, '')) AS SERI_NO
        FROM [dbo].[TODVZ_FIS]
        WHERE FIS_ID = @ID
      `);
        if (!existingRes.recordset.length) {
            throw ApiError.notFound("Döviz fişi bulunamadı.");
        }
        const row = existingRes.recordset[0];
        if (Boolean(row.IPTAL)) {
            throw ApiError.badRequest("Bu döviz fişi zaten iptal edilmiş.");
        }
        const seriNo = String(row.SERI_NO || "");
        const req = pool.request();
        req.input("ID", sql.Int, id);
        req.input("KULLANICI_ID", sql.Int, kullaniciId || 1);
        await req.query(`
      SET XACT_ABORT ON;
      BEGIN TRAN;

      DECLARE @V INT, @T TINYINT, @I BIT, @BH INT, @O FLOAT;
      SELECT
        @V = VEZNE_ID,
        @T = TIP,
        @I = ISNULL(IPTAL, 0),
        @BH = BANKA_HESABI_ID,
        @O = ISNULL(ODEME_TUTARI, 0)
      FROM [dbo].[TODVZ_FIS] WITH (UPDLOCK, ROWLOCK)
      WHERE FIS_ID = @ID;

      IF @I = 0
      BEGIN
        IF @V IS NOT NULL
        BEGIN
          DECLARE @TL_PARA_ID INT = 1;
          SELECT TOP 1 @TL_PARA_ID = PARA_ID
          FROM [dbo].[TODVZ_PARA] WITH (NOLOCK)
          WHERE UPPER(LTRIM(RTRIM(ISNULL(KOD, '')))) IN ('TL', 'TRY', 'TRL')
          ORDER BY CASE WHEN PARA_ID = 1 THEN 0 ELSE 1 END, PARA_ID;

          DECLARE @ETKI TABLE (PARA_ID INT, M FLOAT);

          INSERT INTO @ETKI (PARA_ID, M)
          SELECT PARA_ID, SUM(CASE @T WHEN 0 THEN MIKTAR ELSE -MIKTAR END)
          FROM [dbo].[TODVZ_FIS_SATIRI]
          WHERE FIS_ID = @ID AND BANKA_HESABI_ID IS NULL
          GROUP BY PARA_ID;

          IF @BH IS NULL AND @O <> 0
            INSERT INTO @ETKI (PARA_ID, M)
            VALUES (@TL_PARA_ID, CASE @T WHEN 1 THEN @O ELSE -@O END);

          -- Arbitraj karşı bacaklarının (TODVZ_FIS_ARBITRAJ) vezne bakiye etkisini de geri al
          IF @BH IS NULL AND OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ', 'U') IS NOT NULL
          BEGIN
            INSERT INTO @ETKI (PARA_ID, M)
            SELECT
              A.PARA_ID,
              SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(A.ISLEM_YONU, '')))) = 'satis' OR (LOWER(LTRIM(RTRIM(ISNULL(A.ISLEM_YONU, '')))) <> 'alis' AND @T = 0)
                THEN -ISNULL(A.MIKTAR, 0)
                ELSE ISNULL(A.MIKTAR, 0)
              END)
            FROM [dbo].[TODVZ_FIS_ARBITRAJ] A
            WHERE A.FIS_ID = @ID AND ISNULL(A.PARA_ID, 0) > 0
            GROUP BY A.PARA_ID;

            INSERT INTO @ETKI (PARA_ID, M)
            SELECT
              @TL_PARA_ID,
              SUM(CASE WHEN LOWER(LTRIM(RTRIM(ISNULL(A.ISLEM_YONU, '')))) = 'satis' OR (LOWER(LTRIM(RTRIM(ISNULL(A.ISLEM_YONU, '')))) <> 'alis' AND @T = 0)
                THEN (ISNULL(A.TUTAR, 0) + ISNULL(A.KOMISYON, 0) + ISNULL(A.BMV, 0) + ISNULL(A.KMV, 0))
                ELSE -(ISNULL(A.TUTAR, 0) - ISNULL(A.KOMISYON, 0) - ISNULL(A.BMV, 0) - ISNULL(A.KMV, 0))
              END)
            FROM [dbo].[TODVZ_FIS_ARBITRAJ] A
            WHERE A.FIS_ID = @ID;
          END;

          DECLARE @TOPLAM_ETKI TABLE (PARA_ID INT, M FLOAT);
          INSERT INTO @TOPLAM_ETKI (PARA_ID, M)
          SELECT PARA_ID, SUM(M)
          FROM @ETKI
          GROUP BY PARA_ID
          HAVING ABS(SUM(M)) > 0.000001;

          UPDATE B
          SET B.MIKTAR = B.MIKTAR - E.M
          FROM [dbo].[TODVZ_VEZNE_BAKIYE] B
          INNER JOIN @TOPLAM_ETKI E ON E.PARA_ID = B.PARA_ID
          WHERE B.VEZNE_ID = @V;

          INSERT INTO [dbo].[TODVZ_VEZNE_BAKIYE] (VEZNE_ID, PARA_ID, MIKTAR)
          SELECT @V, E.PARA_ID, -E.M
          FROM @TOPLAM_ETKI E
          WHERE NOT EXISTS (
            SELECT 1 FROM [dbo].[TODVZ_VEZNE_BAKIYE] B
            WHERE B.VEZNE_ID = @V AND B.PARA_ID = E.PARA_ID
          );
        END;

        UPDATE [dbo].[TODVZ_FIS]
        SET IPTAL = 1,
            IPTAL_TARIHI = GETDATE(),
            GUNCELLEYEN_ID = @KULLANICI_ID,
            GUNCELLEME_ZAMANI = GETDATE()
        WHERE FIS_ID = @ID;
      END;

      COMMIT TRAN;
    `);
        if (seriNo) {
            await pool
                .request()
                .input("A", sql.VarChar(200), `Döviz Fişi İşçilik - Fiş No: ${seriNo}`)
                .query(`IF OBJECT_ID('dbo.TODVZ_HESAP_HAREKETI','U') IS NOT NULL DELETE FROM [dbo].[TODVZ_HESAP_HAREKETI] WHERE ACIKLAMA = @A`)
                .catch((e) => logger.warn("İptal edilen döviz fişi işçilik kaydı silinemedi:", e?.message));
        }
        return DovizFisSqlRepository.findById(id, dbContext);
    }
    /**
     * Döviz fişleri silinmez, iptal edilir.
     */
    static async deleteFis(id, dbContext, kullaniciId = 1) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        const metaRes = await pool.request()
            .input("FIS_ID", sql.Int, id)
            .query(`
        SELECT TOP 1
          F.FIS_ID,
          ISNULL(F.IPTAL, 0) AS IPTAL,
          ISNULL(IST.FIS_DIZAYN_TIPI, 0) AS FIS_DIZAYN_TIPI
        FROM [dbo].[TODVZ_FIS] F
        LEFT JOIN [dbo].[TODVZ_ISTATISTIK] IST ON IST.ISTATISTIK_ID = F.ISTATISTIK_ID
        WHERE F.FIS_ID = @FIS_ID
      `);
        const row = metaRes.recordset?.[0];
        if (!row) {
            throw ApiError.notFound("Silinecek döviz fişi bulunamadı.");
        }
        const dizaynTipi = Number(row.FIS_DIZAYN_TIPI ?? 0);
        const isAlreadyIptal = Boolean(row.IPTAL);
        // Sadece fiş dizayn tipi 1 (Gayri Resmi) olan fişler kalıcı silinebilir; diğerleri iptal edilir
        if (dizaynTipi !== 1) {
            await DovizFisSqlRepository.iptalEt(id, dbContext, kullaniciId);
            return true;
        }
        // Henüz iptal edilmediyse önce vezne bakiyesini geri almak için iptalEt çalıştır; zaten iptalse bakiyeyi ikinci kez düşme
        if (!isAlreadyIptal) {
            await DovizFisSqlRepository.iptalEt(id, dbContext, kullaniciId);
        }
        await pool.request()
            .input("DEL_FIS_ID", sql.Int, id)
            .query(`
        BEGIN TRANSACTION;
        BEGIN TRY
          IF OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ', 'U') IS NOT NULL
            DELETE FROM [dbo].[TODVZ_FIS_ARBITRAJ] WHERE FIS_ID = @DEL_FIS_ID;
          IF OBJECT_ID('dbo.TODVZ_FIS_MUSTERI_RESIM', 'U') IS NOT NULL
            DELETE FROM [dbo].[TODVZ_FIS_MUSTERI_RESIM] WHERE FIS_ID = @DEL_FIS_ID;
          IF OBJECT_ID('dbo.TODVZ_FIS_SATIRI', 'U') IS NOT NULL
            DELETE FROM [dbo].[TODVZ_FIS_SATIRI] WHERE FIS_ID = @DEL_FIS_ID;
          DELETE FROM [dbo].[TODVZ_FIS] WHERE FIS_ID = @DEL_FIS_ID;
          COMMIT TRANSACTION;
        END TRY
        BEGIN CATCH
          IF @@TRANCOUNT > 0 ROLLBACK TRANSACTION;
          THROW;
        END CATCH;
      `);
        return true;
    }
    /**
     * Get Vezne Cash & Currency Balances dynamically
     */
    static async getVezneBakiye(vezneId, dbContext) {
        try {
            const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
            let bakiyeler = [];
            let tl = 0;
            let usd = 0;
            let eur = 0;
            // 1. TODVZ_VEZNE_BAKIYE tablosundan çekmeyi dene
            const tableCheck = await pool.request().query(`
        SELECT 1 FROM sys.tables WHERE name = 'TODVZ_VEZNE_BAKIYE'
      `);
            if (tableCheck.recordset && tableCheck.recordset.length > 0) {
                const vbRes = await pool
                    .request()
                    .input("VEZNE_ID", sql.Int, vezneId)
                    .query(`
            SELECT 
              P.PARA_ID,
              UPPER(LTRIM(RTRIM(ISNULL(P.KOD, '')))) AS KOD,
              ISNULL(P.AD, P.KOD) AS AD,
              ISNULL(VB.MIKTAR, 0) AS MIKTAR
            FROM [dbo].[TODVZ_VEZNE_BAKIYE] VB
            INNER JOIN [dbo].[TODVZ_PARA] P ON VB.PARA_ID = P.PARA_ID
            WHERE VB.VEZNE_ID = @VEZNE_ID
            ORDER BY P.SIRA_NO, P.KOD;
          `);
                if (vbRes.recordset && vbRes.recordset.length > 0) {
                    bakiyeler = vbRes.recordset.map((r) => ({
                        paraId: Number(r.PARA_ID),
                        kod: String(r.KOD || "").trim(),
                        ad: String(r.AD || "").trim(),
                        miktar: Number(r.MIKTAR) || 0,
                    }));
                    const tlItem = bakiyeler.find((b) => b.kod === "TL" || b.kod === "TRY");
                    const usdItem = bakiyeler.find((b) => b.kod === "USD");
                    const eurItem = bakiyeler.find((b) => b.kod === "EUR");
                    tl = tlItem ? tlItem.miktar : 0;
                    usd = usdItem ? usdItem.miktar : 0;
                    eur = eurItem ? eurItem.miktar : 0;
                }
            }
            // 2. Eğer TODVZ_VEZNE_BAKIYE boşsa veya yoksa fişlerden dinamik hesapla
            if (bakiyeler.length === 0) {
                const tlRes = await pool
                    .request()
                    .input("VEZNE_ID", sql.Int, vezneId)
                    .query(`
            SELECT 
              SUM(CASE WHEN F.TIP = 1 THEN ISNULL(F.ODEME_TUTARI, 0) WHEN F.TIP = 0 THEN -ISNULL(F.ODEME_TUTARI, 0) ELSE 0 END) AS TL_TOTAL
            FROM [dbo].[TODVZ_FIS] F
            WHERE F.VEZNE_ID = @VEZNE_ID AND (F.IPTAL = 0 OR F.IPTAL IS NULL);
          `);
                const currRes = await pool
                    .request()
                    .input("VEZNE_ID", sql.Int, vezneId)
                    .query(`
            SELECT 
              P.PARA_ID,
              UPPER(LTRIM(RTRIM(ISNULL(P.KOD, '')))) AS KOD,
              ISNULL(P.AD, P.KOD) AS AD,
              SUM(CASE WHEN F.TIP = 0 THEN ISNULL(S.MIKTAR, 0) WHEN F.TIP = 1 THEN -ISNULL(S.MIKTAR, 0) ELSE 0 END) AS MIKTAR
            FROM [dbo].[TODVZ_FIS_SATIRI] S
            INNER JOIN [dbo].[TODVZ_FIS] F ON S.FIS_ID = F.FIS_ID
            INNER JOIN [dbo].[TODVZ_PARA] P ON S.PARA_ID = P.PARA_ID
            WHERE F.VEZNE_ID = @VEZNE_ID AND (F.IPTAL = 0 OR F.IPTAL IS NULL)
            GROUP BY P.PARA_ID, P.KOD, P.AD
            ORDER BY P.KOD;
          `);
                tl = tlRes.recordset?.[0]?.TL_TOTAL || 0;
                if (currRes.recordset) {
                    bakiyeler = currRes.recordset.map((r) => ({
                        paraId: Number(r.PARA_ID),
                        kod: String(r.KOD || "").trim(),
                        ad: String(r.AD || "").trim(),
                        miktar: Number(r.MIKTAR) || 0,
                    }));
                    const usdItem = bakiyeler.find((b) => b.kod === "USD");
                    const eurItem = bakiyeler.find((b) => b.kod === "EUR");
                    usd = usdItem ? usdItem.miktar : 0;
                    eur = eurItem ? eurItem.miktar : 0;
                }
            }
            return { tl, usd, eur, bakiyeler };
        }
        catch (e) {
            logger.warn("getVezneBakiye error, returning 0:", e);
            return { tl: 0, usd: 0, eur: 0, bakiyeler: [] };
        }
    }
    /**
     * Auto-ensure columns for Fiş Aktarma on both source and target databases
     */
    static async ensureAktarmaSchema(pool, targetDb) {
        const dbPrefix = targetDb && targetDb.trim() ? `[${targetDb.trim().replace(/[\[\]]/g, "")}].` : "";
        try {
            await pool.request().query(`
        IF COL_LENGTH('${dbPrefix}dbo.TODVZ_TANIM', 'FIS_AKTARILACAK_HESAP_ID') IS NULL
        BEGIN
          BEGIN TRY
            ALTER TABLE ${dbPrefix}[dbo].[TODVZ_TANIM] ADD [FIS_AKTARILACAK_HESAP_ID] INT NULL;
          END TRY BEGIN CATCH END CATCH
        END;

        IF COL_LENGTH('${dbPrefix}dbo.TODVZ_TANIM', 'FIS_AKTARMA_HESABI') IS NULL
        BEGIN
          BEGIN TRY
            ALTER TABLE ${dbPrefix}[dbo].[TODVZ_TANIM] ADD [FIS_AKTARMA_HESABI] VARCHAR(50) NULL;
          END TRY BEGIN CATCH END CATCH
        END;

        IF COL_LENGTH('${dbPrefix}dbo.TODVZ_FIS', 'AKTARILDI') IS NULL
        BEGIN
          BEGIN TRY
            ALTER TABLE ${dbPrefix}[dbo].[TODVZ_FIS] ADD [AKTARILDI] BIT NOT NULL CONSTRAINT DF_${targetDb ? targetDb.replace(/\W/g, "") : "DVZ"}_AKTARILDI DEFAULT(0);
          END TRY BEGIN CATCH END CATCH
        END;

        IF COL_LENGTH('${dbPrefix}dbo.TODVZ_FIS', 'AKTARIM_TARIHI') IS NULL
        BEGIN
          BEGIN TRY
            ALTER TABLE ${dbPrefix}[dbo].[TODVZ_FIS] ADD [AKTARIM_TARIHI] DATETIME NULL;
          END TRY BEGIN CATCH END CATCH
        END;

        IF COL_LENGTH('${dbPrefix}dbo.TODVZ_FIS', 'KAYNAK_FIS_ID') IS NULL
        BEGIN
          BEGIN TRY
            ALTER TABLE ${dbPrefix}[dbo].[TODVZ_FIS] ADD [KAYNAK_FIS_ID] INT NULL;
          END TRY BEGIN CATCH END CATCH
        END;

        IF COL_LENGTH('${dbPrefix}dbo.TODVZ_FIS', 'IS_ARBITRAJ') IS NULL
        BEGIN
          BEGIN TRY
            ALTER TABLE ${dbPrefix}[dbo].[TODVZ_FIS] ADD [IS_ARBITRAJ] BIT NOT NULL CONSTRAINT DF_${targetDb ? targetDb.replace(/\W/g, "") : "DVZ"}_IS_ARBITRAJ DEFAULT(0);
          END TRY BEGIN CATCH END CATCH
        END;

        IF COL_LENGTH('${dbPrefix}dbo.TODVZ_FIS', 'AKTARIM_BAKIYE_ISLENDI') IS NULL
        BEGIN
          BEGIN TRY
            ALTER TABLE ${dbPrefix}[dbo].[TODVZ_FIS] ADD [AKTARIM_BAKIYE_ISLENDI] BIT NULL;
          END TRY BEGIN CATCH END CATCH
        END;

        IF OBJECT_ID('${dbPrefix}dbo.TODVZ_FIS_ARBITRAJ', 'U') IS NULL
        BEGIN
          BEGIN TRY
            CREATE TABLE ${dbPrefix}[dbo].[TODVZ_FIS_ARBITRAJ] (
              [ARBITRAJ_ID] INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
              [FIS_ID] INT NOT NULL,
              [SATIR_NO] INT NOT NULL DEFAULT 1,
              [ISLEM_YONU] VARCHAR(10) NOT NULL DEFAULT 'satis',
              [PARA_ID] INT NOT NULL DEFAULT 1,
              [PARA_KODU] VARCHAR(20) NULL,
              [PARA_ADI] VARCHAR(100) NULL,
              [MIKTAR] DECIMAL(18,4) NOT NULL DEFAULT 0,
              [KUR] DECIMAL(18,6) NOT NULL DEFAULT 0,
              [TUTAR] DECIMAL(18,2) NOT NULL DEFAULT 0,
              [KOMISYON_ORANI] DECIMAL(9,4) NOT NULL DEFAULT 0,
              [KOMISYON] DECIMAL(18,2) NOT NULL DEFAULT 0,
              [BMV_ORANI] DECIMAL(9,4) NOT NULL DEFAULT 0,
              [BMV] DECIMAL(18,2) NOT NULL DEFAULT 0,
              [KMV_ORANI] DECIMAL(9,4) NOT NULL DEFAULT 0,
              [KMV] DECIMAL(18,2) NOT NULL DEFAULT 0,
              [IS_MADEN] BIT NOT NULL DEFAULT 0,
              [MILYEM] INT NOT NULL DEFAULT 1000,
              [SERI_NO] VARCHAR(30) NULL,
              [BELGE_NO] VARCHAR(50) NULL,
              [ETTN] VARCHAR(50) NULL,
              [GIRIS_KOD] VARCHAR(20) NULL,
              [GIRIS_MIKTAR] DECIMAL(18,4) NULL,
              [CIKIS_KOD] VARCHAR(20) NULL,
              [CIKIS_MIKTAR] DECIMAL(18,4) NULL,
              [PARITE] DECIMAL(18,6) NULL,
              [HEDEF_TL_TUTAR] DECIMAL(18,2) NULL,
              [CARI_ID] INT NULL,
              [CARI_KODU] VARCHAR(50) NULL,
              [CARI_UNVAN] VARCHAR(250) NULL,
              [VKN_TCKN] VARCHAR(50) NULL,
              [ISTATISTIK_KODU] VARCHAR(50) NULL,
              [DETAY_JSON] NVARCHAR(MAX) NULL,
              [EKLEME_ZAMANI] DATETIME NOT NULL DEFAULT GETDATE(),
              [GUNCELLEME_ZAMANI] DATETIME NOT NULL DEFAULT GETDATE()
            );
            CREATE NONCLUSTERED INDEX [IX_TODVZ_FIS_ARBITRAJ_FIS_ID]
            ON ${dbPrefix}[dbo].[TODVZ_FIS_ARBITRAJ] ([FIS_ID]);
          END TRY BEGIN CATCH END CATCH
        END;
      `);
        }
        catch (e) {
            // Ignored if permissions are restricted
        }
    }
    /**
     * Fiş aktarma hedef veritabanı çözümleme ve ortak alan (cross-tenant) güvenlik kontrolü:
     * - İstekten hedef verilmediyse TODVZ_TANIM.DIGER_VERITABANI_ADI kullanılır.
     * - İstekten farklı bir hedef seçildiyse, ADM_FIRMA üzerinde aktif veritabanı ile AYNI MUSTERI_NO'ya ait
     *   olduğu doğrulanır; başka müşterinin veritabanına aktarım kesinlikle reddedilir.
     */
    static async aktarmaHedefi(tanim, istenen, currentDbName) {
        const temizle = (v) => String(v ?? "").trim().replace(/[\[\]]/g, "");
        const tanimHedef = temizle(tanim?.DIGER_VERITABANI_ADI);
        const istek = temizle(istenen);
        const currentDb = temizle(currentDbName);
        if (!istek)
            return tanimHedef;
        if (tanimHedef && istek.toLowerCase() === tanimHedef.toLowerCase())
            return tanimHedef;
        // İstekten farklı bir hedef DB seçildiyse aynı müşteriye (MUSTERI_NO) ait olduğunu doğrula
        if (adminYapilandirildiMi() && currentDb) {
            try {
                const adminPool = await getAdminPool();
                const curRes = await adminPool
                    .request()
                    .input("curDb", sql.NVarChar(128), currentDb)
                    .query("SELECT TOP 1 MUSTERI_NO FROM dbo.ADM_FIRMA WHERE LOWER(DB_NAME) = LOWER(@curDb)");
                const musteriNo = String(curRes.recordset?.[0]?.MUSTERI_NO || "").trim();
                if (musteriNo) {
                    const targetRes = await adminPool
                        .request()
                        .input("mno", sql.VarChar(50), musteriNo)
                        .input("targetDb", sql.NVarChar(128), istek)
                        .query("SELECT TOP 1 DB_NAME FROM dbo.ADM_FIRMA WHERE MUSTERI_NO = @mno AND LOWER(DB_NAME) = LOWER(@targetDb) AND DURUM IN ('AKTIF', 'DONDURULMUS') AND BAGLANTI_MODU <> 'setup'");
                    if (targetRes.recordset && targetRes.recordset.length > 0) {
                        return String(targetRes.recordset[0].DB_NAME).trim();
                    }
                }
            }
            catch {
                // Admin DB erişilemiyorsa aşağıda güvenli red çalışır
            }
        }
        throw ApiError.badRequest(`Seçilen hedef veritabanı ('${istek}') bu müşteriye ait geçerli bir hedef alan değil. Yalnızca firmanıza ait diğer veritabanları seçilebilir.`);
    }
    /**
     * Hedef veritabanı için kendi SQL giriş bilgileriyle (ADM_FIRMA.DB_USER / DB_SIFRE_ENC) ayrı havuz açar.
     * Bulut ortamında her firma veritabanının kendi kısıtlı SQL kullanıcısı olduğu için çapraz DB yetki hatasını
     * ("The server principal ... is not able to access the database ... under the current security context") önler.
     */
    static async getTargetDbPool(targetDb, sourceDbContext) {
        const srcCreds = getStoredDbCredentials(sourceDbContext?.dbServer, sourceDbContext?.dbName);
        const cleanTargetDb = String(targetDb || "").trim();
        if (adminYapilandirildiMi()) {
            try {
                const adminPool = await getAdminPool();
                const res = await adminPool
                    .request()
                    .input("dbName", sql.NVarChar(128), cleanTargetDb)
                    .query("SELECT TOP 1 DB_SERVER, DB_PORT, DB_NAME, DB_USER, DB_SIFRE_ENC FROM dbo.ADM_FIRMA WHERE LOWER(LTRIM(RTRIM(DB_NAME))) = LOWER(LTRIM(RTRIM(@dbName))) ORDER BY CASE WHEN DURUM = 'AKTIF' THEN 0 WHEN DURUM = 'DONDURULMUS' THEN 1 ELSE 2 END, FIRMA_ID DESC");
                if (res.recordset && res.recordset.length > 0) {
                    const f = res.recordset[0];
                    const rawServer = String(f.DB_SERVER || sourceDbContext?.dbServer || "localhost").trim();
                    const dbServer = f.DB_PORT && !rawServer.includes(",") && !rawServer.includes(":")
                        ? `${rawServer},${f.DB_PORT}`
                        : rawServer;
                    const targetDbName = String(f.DB_NAME || cleanTargetDb).trim();
                    const dbUser = (f.DB_USER ? String(f.DB_USER).trim() : "") || srcCreds?.user || undefined;
                    const dbPass = (f.DB_SIFRE_ENC ? (sifreCoz(f.DB_SIFRE_ENC) ?? undefined) : undefined) ||
                        srcCreds?.password ||
                        undefined;
                    if (dbUser && dbPass) {
                        setDbCredentials(dbServer, targetDbName, dbUser, dbPass);
                    }
                    return await getDbPool(dbServer, targetDbName, dbUser, dbPass);
                }
            }
            catch (e) {
                logger.warn(`[Fiş Aktarma] Hedef DB (${cleanTargetDb}) ADM_FIRMA havuzu açılamadı: ${e?.message}`);
            }
        }
        // Merkez kaydı bulunamazsa mevcut oturumun kayıtlı SQL bilgileriyle hedef veritabanına bağlan (varsayılan 'sa' şifresine düşme)
        if (srcCreds?.user && srcCreds?.password) {
            setDbCredentials(sourceDbContext?.dbServer, cleanTargetDb, srcCreds.user, srcCreds.password);
        }
        return await getDbPool(sourceDbContext?.dbServer, cleanTargetDb, srcCreds?.user, srcCreds?.password);
    }
    /**
     * Preview receipts to be transferred based on date range and design/statistic code
     */
    static async getAktarmaOnizleme(params, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        await DovizFisSqlRepository.ensureAktarmaSchema(pool);
        // 1. Get definitions to check configured target database and target account
        const currentDb = (dbContext?.dbName || "").trim().toLowerCase();
        const tanimRes = await pool.request().query("SELECT TOP 1 * FROM [dbo].[TODVZ_TANIM]");
        const tanim = tanimRes.recordset?.[0] || {};
        // Hedef yalnız firma tanımındaki fiş aktarma alanı (DIGER_VERITABANI_ADI); istekteki ad hedef olarak kullanılmaz (farklıysa
        // reddedilir) — istekten gelen ad başka firmanın veritabanına yazdırabiliyordu (ortak alan denetimi 19.11.2026, #49)
        let targetDb = await DovizFisSqlRepository.aktarmaHedefi(tanim, params.hedefVeritabani, dbContext?.dbName);
        if (targetDb && targetDb.toLowerCase() === currentDb) {
            targetDb = "";
        }
        let targetPool = null;
        if (targetDb) {
            try {
                targetPool = await DovizFisSqlRepository.getTargetDbPool(targetDb, dbContext);
                await DovizFisSqlRepository.ensureAktarmaSchema(targetPool);
            }
            catch (e) {
                logger.warn(`[Fiş Aktarma Önizleme] Hedef veritabanına (${targetDb}) bağlanılamadı: ${e?.message}`);
                targetDb = "";
                targetPool = null;
            }
        }
        // 2. Resolve target account details
        let hedefHesapId = tanim.FIS_AKTARILACAK_HESAP_ID ? Number(tanim.FIS_AKTARILACAK_HESAP_ID) : null;
        let hedefHesapAdi = (tanim.FIS_AKTARMA_HESABI || "").trim();
        let hedefHesapKodu = "";
        if (hedefHesapId) {
            const lookupPool = targetPool || pool;
            try {
                // Önce TODVZ_CARI_KART tablosunda ara (Kolon: AD)
                const cRes = await lookupPool.request().query(`
          SELECT TOP 1 CARI_KART_ID, KOD, AD FROM [dbo].[TODVZ_CARI_KART] WHERE CARI_KART_ID = ${hedefHesapId}
        `);
                if (cRes.recordset && cRes.recordset.length > 0) {
                    hedefHesapKodu = (cRes.recordset[0].KOD || "").trim();
                    hedefHesapAdi = (cRes.recordset[0].AD || "").trim();
                }
                else {
                    const hRes = await lookupPool.request().query(`
            SELECT TOP 1 HESAP_ID, KOD, AD FROM [dbo].[TODVZ_HESAP] WHERE HESAP_ID = ${hedefHesapId}
          `);
                    if (hRes.recordset && hRes.recordset.length > 0) {
                        hedefHesapKodu = (hRes.recordset[0].KOD || "").trim();
                        hedefHesapAdi = (hRes.recordset[0].AD || "").trim();
                    }
                }
            }
            catch (e) {
                try {
                    const sRes = await pool.request().query(`
            SELECT TOP 1 CARI_KART_ID, KOD, AD FROM [dbo].[TODVZ_CARI_KART] WHERE CARI_KART_ID = ${hedefHesapId}
          `);
                    if (sRes.recordset && sRes.recordset.length > 0) {
                        hedefHesapKodu = (sRes.recordset[0].KOD || "").trim();
                        hedefHesapAdi = (sRes.recordset[0].AD || "").trim();
                    }
                }
                catch { }
            }
        }
        // 3. Query source receipts (SARGable date range, NOLOCK, no per-row correlated subquery)
        const req = pool.request();
        req.input("ILK_TARIH", sql.VarChar(10), params.ilkTarih);
        req.input("SON_TARIH", sql.VarChar(10), params.sonTarih);
        let query = `
      SELECT 
        F.FIS_ID AS fisId,
        F.TIP AS tip,
        CASE WHEN F.TIP = 1 THEN 'Satış' ELSE 'Alış' END AS tipLabel,
        CONVERT(VARCHAR(10), F.TARIH, 120) AS tarih,
        CONVERT(VARCHAR(8), F.ZAMAN, 108) AS zaman,
        RTRIM(ISNULL(F.SERI_NO, '')) AS seriNo,
        RTRIM(ISNULL(F.BELGE_NO, '')) AS belgeNo,
        F.GELIS_NEDENI AS gelisNedeni,
        F.KUR_TURU AS kurTuru,
        F.CARI_KART_ID AS cariKartId,
        F.BANKA_HESABI_ID AS bankaHesabiId,
        F.UNVAN AS unvan,
        F.VERGI_KIMLIK_NO AS vergiKimlikNo,
        F.TOPLAM_TUTAR AS toplamTutar,
        F.ODEME_TUTARI AS odemeTutari,
        ISNULL(F.AKTARILDI, 0) AS aktarildi,
        F.AKTARIM_TARIHI AS aktarimTarihi,
        ISNULL(F.IS_ARBITRAJ, 0) AS isArbitraj,
        F.ISTATISTIK_ID AS istatistikId,
        ISNULL(IST.KOD, '') AS istatistikKodu,
        ISNULL(IST.ACIKLAMA, '') AS istatistikAdi,
        ISNULL(IST.FIS_DIZAYN_TIPI, 0) AS dizaynTipi,
        F.GUID AS guid
      FROM [dbo].[TODVZ_FIS] F WITH (NOLOCK)
      LEFT JOIN [dbo].[TODVZ_ISTATISTIK] IST WITH (NOLOCK) ON IST.ISTATISTIK_ID = F.ISTATISTIK_ID
      WHERE ISNULL(F.IPTAL, 0) = 0
        AND F.TARIH >= CAST(@ILK_TARIH AS DATE)
        AND F.TARIH < DATEADD(DAY, 1, CAST(@SON_TARIH AS DATE))
        AND ISNULL(IST.FIS_DIZAYN_TIPI, 0) <> 1
    `;
        if (params.kaynakHesapId || (params.kaynakHesapUnvan && params.kaynakHesapUnvan.trim() !== "")) {
            const conds = [];
            if (params.kaynakHesapId) {
                req.input("KAYNAK_HESAP_ID", sql.Int, Number(params.kaynakHesapId));
                conds.push("(F.CARI_KART_ID = @KAYNAK_HESAP_ID OR F.BANKA_HESABI_ID = @KAYNAK_HESAP_ID)");
            }
            if (params.kaynakHesapUnvan && params.kaynakHesapUnvan.trim() !== "") {
                req.input("KAYNAK_UNVAN", sql.VarChar(200), params.kaynakHesapUnvan.trim());
                conds.push("(F.UNVAN = @KAYNAK_UNVAN OR F.UNVAN LIKE '%' + @KAYNAK_UNVAN + '%')");
            }
            if (conds.length > 0) {
                query += ` AND (${conds.join(" OR ")})`;
            }
        }
        if (params.dizaynKodu !== undefined && params.dizaynKodu !== null && params.dizaynKodu !== "" && params.dizaynKodu !== "all") {
            const dNum = Number(params.dizaynKodu);
            req.input("DIZAYN_VAL", sql.VarChar(50), String(params.dizaynKodu).trim());
            if (!isNaN(dNum)) {
                req.input("DIZAYN_NUM", sql.Int, dNum);
                query += ` AND (ISNULL(IST.FIS_DIZAYN_TIPI, 0) = @DIZAYN_NUM OR UPPER(LTRIM(RTRIM(IST.KOD))) = UPPER(LTRIM(RTRIM(@DIZAYN_VAL))))`;
            }
            else {
                query += ` AND UPPER(LTRIM(RTRIM(IST.KOD))) = UPPER(LTRIM(RTRIM(@DIZAYN_VAL)))`;
            }
        }
        query += ` ORDER BY F.TARIH ASC, F.FIS_ID ASC`;
        // 4. Bulk-fetch target DB matches in ONE single query in parallel (replaces N+1 loop of 5000+ queries!)
        const checkPool = targetPool || pool;
        const bulkTargetPromise = (async () => {
            try {
                const bulkReq = checkPool.request();
                bulkReq.input("ILK_TARIH", sql.VarChar(10), params.ilkTarih);
                bulkReq.input("SON_TARIH", sql.VarChar(10), params.sonTarih);
                const bulkSql = targetPool
                    ? `SELECT FIS_ID, KAYNAK_FIS_ID, RTRIM(ISNULL(SERI_NO, '')) AS SERI_NO, RTRIM(ISNULL(BELGE_NO, '')) AS BELGE_NO, CONVERT(VARCHAR(10), TARIH, 120) AS TARIH
             FROM [dbo].[TODVZ_FIS] WITH (NOLOCK)
             WHERE KAYNAK_FIS_ID IS NOT NULL
                OR (TARIH >= CAST(@ILK_TARIH AS DATE) AND TARIH < DATEADD(DAY, 1, CAST(@SON_TARIH AS DATE)))`
                    : `SELECT FIS_ID, KAYNAK_FIS_ID
             FROM [dbo].[TODVZ_FIS] WITH (NOLOCK)
             WHERE KAYNAK_FIS_ID IS NOT NULL`;
                const bRes = await bulkReq.query(bulkSql);
                return bRes.recordset || [];
            }
            catch {
                return [];
            }
        })();
        const [fisRes, targetRows] = await Promise.all([req.query(query), bulkTargetPromise]);
        const rawFisler = fisRes.recordset || [];
        const targetByKaynakId = new Map();
        const targetByDocKey = new Map();
        for (const tr of targetRows) {
            const tFisId = Number(tr.FIS_ID);
            const kId = tr.KAYNAK_FIS_ID != null ? Number(tr.KAYNAK_FIS_ID) : null;
            if (kId && Number.isFinite(kId) && (!targetPool ? tFisId !== kId : true)) {
                if (!targetByKaynakId.has(kId))
                    targetByKaynakId.set(kId, tFisId);
            }
            if (targetPool) {
                const key = `${String(tr.SERI_NO || "").trim()}|${String(tr.BELGE_NO || "").trim()}|${String(tr.TARIH || "").trim()}`;
                if (!targetByDocKey.has(key))
                    targetByDocKey.set(key, tFisId);
            }
        }
        const kaynakFisler = [];
        let toplamTutar = 0;
        for (const f of rawFisler) {
            const tutarNum = Number(f.toplamTutar || f.odemeTutari || 0);
            toplamTutar += tutarNum;
            let targetFisId = targetByKaynakId.get(Number(f.fisId)) ?? null;
            if (targetFisId === null && targetPool) {
                const key = `${String(f.seriNo || "").trim()}|${String(f.belgeNo || "").trim()}|${String(f.tarih || "").trim()}`;
                targetFisId = targetByDocKey.get(key) ?? null;
            }
            const hedefteVar = targetFisId !== null;
            const dahaOnceAktarildi = Boolean(f.aktarildi) || hedefteVar;
            kaynakFisler.push({
                ...f,
                toplamTutar: Number(f.toplamTutar || 0),
                odemeTutari: Number(f.odemeTutari || 0),
                tutar: tutarNum,
                dizaynKodu: f.dizaynTipi !== undefined ? String(f.dizaynTipi) : undefined,
                dahaOnceAktarildi,
                hedefteMevcut: hedefteVar,
                hedefDurumu: hedefteVar ? "GUNCELLEME" : "YENI",
                targetFisId,
                durum: hedefteVar ? "GUNCELLEME" : "YENI_KAYIT",
                durumLabel: hedefteVar ? "Güncellenecek" : "Yeni Kayıt Eklenecek",
            });
        }
        const yeniEklenecekSayisi = kaynakFisler.filter((x) => x.hedefDurumu === "YENI").length;
        const guncellenecekSayisi = kaynakFisler.filter((x) => x.hedefDurumu === "GUNCELLEME").length;
        const zatenAktarilmisSayisi = kaynakFisler.filter((x) => x.dahaOnceAktarildi).length;
        return {
            fisler: kaynakFisler,
            kaynakFisler,
            ozet: {
                toplamFisSayisi: kaynakFisler.length,
                yeniEklenecekSayisi,
                guncellenecekSayisi,
                zatenAktarilmisSayisi,
                toplamTutarTl: toplamTutar,
            },
            toplamFisSayisi: kaynakFisler.length,
            toplamTutar,
            hedefVeritabani: targetDb,
            hedefHesap: hedefHesapId
                ? {
                    id: hedefHesapId,
                    kod: hedefHesapKodu,
                    unvan: hedefHesapAdi || hedefHesapKodu,
                }
                : null,
            hedefHesapId,
            hedefHesapAdi,
            hedefHesapKodu,
        };
    }
    /**
     * Execute receipt transfer to target database and account
     */
    static async calistirAktarma(payload, dbContext, kullaniciId = 1) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        await DovizFisSqlRepository.ensureAktarmaSchema(pool);
        // 1. Resolve definitions and target DB
        const currentDb = (dbContext?.dbName || "").trim().toLowerCase();
        const tanimRes = await pool.request().query("SELECT TOP 1 * FROM [dbo].[TODVZ_TANIM]");
        const tanim = tanimRes.recordset?.[0] || {};
        // Hedef yalnız firma tanımındaki fiş aktarma alanı; istekteki ad hedef olarak kullanılmaz (farklıysa reddedilir) (ortak alan denetimi 19.11.2026, #49)
        let targetDb = await DovizFisSqlRepository.aktarmaHedefi(tanim, payload.hedefVeritabani, dbContext?.dbName);
        if (!targetDb || (currentDb && targetDb.toLowerCase() === currentDb)) {
            throw new Error("Aktif çalışılan veritabanına fiş aktarımı yapılamaz. Lütfen firmanıza ait farklı bir hedef veritabanı alanı seçiniz.");
        }
        const targetPool = await DovizFisSqlRepository.getTargetDbPool(targetDb, dbContext);
        await DovizFisSqlRepository.ensureAktarmaSchema(targetPool);
        // 2. Resolve target account
        const hedefHesapId = payload.hedefHesapId || tanim.FIS_AKTARILACAK_HESAP_ID;
        let targetUnvan = (payload.hedefHesapUnvan || tanim.FIS_AKTARMA_HESABI || "").trim();
        let targetVkn = "";
        let targetCariKartId = null;
        let targetBankaHesabiId = null;
        if (hedefHesapId) {
            try {
                // Önce CARI_KART tablosunda ara (Kolon: AD)
                const cRes = await targetPool.request().query(`
          SELECT TOP 1 CARI_KART_ID, KOD, AD, VERGI_KIMLIK_NO 
          FROM [dbo].[TODVZ_CARI_KART] 
          WHERE CARI_KART_ID = ${hedefHesapId}
        `);
                if (cRes.recordset && cRes.recordset.length > 0) {
                    targetCariKartId = Number(cRes.recordset[0].CARI_KART_ID);
                    targetUnvan = (cRes.recordset[0].AD || targetUnvan).trim();
                    targetVkn = (cRes.recordset[0].VERGI_KIMLIK_NO || "").trim();
                }
                else {
                    // Kasa/Banka HESAP tablosunda ara
                    const hRes = await targetPool.request().query(`
            SELECT TOP 1 HESAP_ID, KOD, AD 
            FROM [dbo].[TODVZ_HESAP] 
            WHERE HESAP_ID = ${hedefHesapId}
          `);
                    if (hRes.recordset && hRes.recordset.length > 0) {
                        targetBankaHesabiId = Number(hRes.recordset[0].HESAP_ID);
                        targetUnvan = (hRes.recordset[0].AD || hRes.recordset[0].KOD || targetUnvan).trim();
                    }
                }
            }
            catch {
                // Fall back to source DB
                try {
                    const cRes = await pool.request().query(`
            SELECT TOP 1 CARI_KART_ID, KOD, AD, VERGI_KIMLIK_NO 
            FROM [dbo].[TODVZ_CARI_KART] 
            WHERE CARI_KART_ID = ${hedefHesapId}
          `);
                    if (cRes.recordset && cRes.recordset.length > 0) {
                        targetCariKartId = Number(cRes.recordset[0].CARI_KART_ID);
                        targetUnvan = (cRes.recordset[0].AD || targetUnvan).trim();
                        targetVkn = (cRes.recordset[0].VERGI_KIMLIK_NO || "").trim();
                    }
                    else {
                        const sRes = await pool.request().query(`
              SELECT TOP 1 HESAP_ID, KOD, AD FROM [dbo].[TODVZ_HESAP] WHERE HESAP_ID = ${hedefHesapId}
            `);
                        if (sRes.recordset && sRes.recordset.length > 0) {
                            targetBankaHesabiId = Number(sRes.recordset[0].HESAP_ID);
                            targetUnvan = (sRes.recordset[0].AD || targetUnvan).trim();
                        }
                    }
                }
                catch { }
            }
        }
        // Ünvan varsa ve targetCariKartId henüz boşsa, cari kartı ünvan veya kod ile de bulmayı dene:
        if (!targetCariKartId && targetUnvan) {
            try {
                const uReq = targetPool.request();
                uReq.input("UNVAN_SEARCH", sql.VarChar(200), targetUnvan);
                const cByUnvan = await uReq.query(`
          SELECT TOP 1 CARI_KART_ID, KOD, AD, VERGI_KIMLIK_NO 
          FROM [dbo].[TODVZ_CARI_KART] 
          WHERE AD = @UNVAN_SEARCH OR AD LIKE '%' + @UNVAN_SEARCH + '%' OR KOD = @UNVAN_SEARCH
        `);
                if (cByUnvan.recordset && cByUnvan.recordset.length > 0) {
                    targetCariKartId = Number(cByUnvan.recordset[0].CARI_KART_ID);
                    targetUnvan = (cByUnvan.recordset[0].AD || targetUnvan).trim();
                    targetVkn = (cByUnvan.recordset[0].VERGI_KIMLIK_NO || "").trim();
                }
            }
            catch { }
        }
        // 3. Find source slips to transfer (büyük ID listelerinde 500'lük parçalara böl)
        let sourceSlips = [];
        const baseSelectSql = `
      SELECT F.*, IST.KOD AS ISTATISTIK_KOD, IST.FIS_DIZAYN_TIPI AS DIZAYN_TIPI
      FROM [dbo].[TODVZ_FIS] F
      LEFT JOIN [dbo].[TODVZ_ISTATISTIK] IST ON IST.ISTATISTIK_ID = F.ISTATISTIK_ID
      WHERE ISNULL(F.IPTAL, 0) = 0
        AND ISNULL(IST.FIS_DIZAYN_TIPI, 0) <> 1
    `;
        if (payload.secilenFisIdler && payload.secilenFisIdler.length > 0) {
            const uniqueIds = Array.from(new Set(payload.secilenFisIdler.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0)));
            const CHUNK_SIZE = 500;
            for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
                const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
                const chunkRes = await pool.request().query(`${baseSelectSql} AND F.FIS_ID IN (${chunk.join(",")}) ORDER BY F.TARIH ASC, F.FIS_ID ASC`);
                if (chunkRes.recordset?.length) {
                    sourceSlips.push(...chunkRes.recordset);
                }
            }
            sourceSlips.sort((a, b) => {
                const ta = a.TARIH ? new Date(a.TARIH).getTime() : 0;
                const tb = b.TARIH ? new Date(b.TARIH).getTime() : 0;
                if (ta !== tb)
                    return ta - tb;
                return Number(a.FIS_ID) - Number(b.FIS_ID);
            });
        }
        else {
            const req = pool.request();
            let query = baseSelectSql;
            if (payload.ilkTarih && String(payload.ilkTarih).trim() !== "") {
                req.input("ILK_TARIH", sql.VarChar(10), String(payload.ilkTarih).trim());
                query += ` AND CAST(F.TARIH AS DATE) >= CAST(@ILK_TARIH AS DATE)`;
            }
            if (payload.sonTarih && String(payload.sonTarih).trim() !== "") {
                req.input("SON_TARIH", sql.VarChar(10), String(payload.sonTarih).trim());
                query += ` AND CAST(F.TARIH AS DATE) <= CAST(@SON_TARIH AS DATE)`;
            }
            if (payload.dizaynKodu !== undefined && payload.dizaynKodu !== null && payload.dizaynKodu !== "" && payload.dizaynKodu !== "all") {
                const dNum = Number(payload.dizaynKodu);
                req.input("DIZAYN_VAL", sql.VarChar(50), String(payload.dizaynKodu).trim());
                if (!isNaN(dNum)) {
                    req.input("DIZAYN_NUM", sql.Int, dNum);
                    query += ` AND (ISNULL(IST.FIS_DIZAYN_TIPI, 0) = @DIZAYN_NUM OR UPPER(LTRIM(RTRIM(IST.KOD))) = UPPER(LTRIM(RTRIM(@DIZAYN_VAL))))`;
                }
                else {
                    query += ` AND UPPER(LTRIM(RTRIM(IST.KOD))) = UPPER(LTRIM(RTRIM(@DIZAYN_VAL)))`;
                }
            }
            if (payload.kaynakHesapId || (payload.kaynakHesapUnvan && payload.kaynakHesapUnvan.trim() !== "")) {
                const conds = [];
                if (payload.kaynakHesapId) {
                    req.input("KAYNAK_HESAP_ID", sql.Int, Number(payload.kaynakHesapId));
                    conds.push("(F.CARI_KART_ID = @KAYNAK_HESAP_ID OR F.BANKA_HESABI_ID = @KAYNAK_HESAP_ID)");
                }
                if (payload.kaynakHesapUnvan && payload.kaynakHesapUnvan.trim() !== "") {
                    req.input("KAYNAK_UNVAN", sql.VarChar(200), payload.kaynakHesapUnvan.trim());
                    conds.push("(F.UNVAN = @KAYNAK_UNVAN OR F.UNVAN LIKE '%' + @KAYNAK_UNVAN + '%')");
                }
                if (conds.length > 0) {
                    query += ` AND (${conds.join(" OR ")})`;
                }
            }
            query += ` ORDER BY F.TARIH ASC, F.FIS_ID ASC`;
            const sourceRes = await req.query(query);
            sourceSlips = sourceRes.recordset || [];
        }
        if (sourceSlips.length === 0) {
            return {
                success: true,
                toplamIstek: 0,
                aktarilanSayisi: 0,
                yeniEklenenSayisi: 0,
                guncellenenSayisi: 0,
                hatalar: [],
                aktarilanToplam: 0,
                yeniKayit: 0,
                guncellenen: 0,
                aktarilanDetaylar: [],
                message: "Seçilen kriterlere uygun aktarılacak fiş bulunamadı.",
            };
        }
        // 3.5 Hedef veritabanındaki referans tablolarını (FK) önceden yükle — FK uyumsuzluklarından kaynaklı hataları önle
        const loadTargetIdSet = async (q) => {
            try {
                const r = await targetPool.request().query(q);
                return new Set((r.recordset || []).map((row) => Number(Object.values(row)[0])).filter((n) => Number.isFinite(n)));
            }
            catch {
                return new Set();
            }
        };
        const [targetVezneRes, sourceVezneRes, validKullaniciIds, targetCariRes, sourceCariRes, validTabloMaddesiIds, validUlkeIds, targetIstatistikRes, targetParaRes, sourceParaRes,] = await Promise.all([
            targetPool.request().query(`SELECT VEZNE_ID, KOD FROM [dbo].[TODVZ_VEZNE]`).catch(() => ({ recordset: [] })),
            pool.request().query(`SELECT VEZNE_ID, KOD FROM [dbo].[TODVZ_VEZNE]`).catch(() => ({ recordset: [] })),
            loadTargetIdSet(`SELECT KULLANICI_ID FROM [dbo].[TODVZ_KULLANICI]`),
            targetPool.request().query(`SELECT CARI_KART_ID, KOD FROM [dbo].[TODVZ_CARI_KART]`).catch(() => ({ recordset: [] })),
            pool.request().query(`SELECT CARI_KART_ID, KOD FROM [dbo].[TODVZ_CARI_KART]`).catch(() => ({ recordset: [] })),
            loadTargetIdSet(`SELECT TABLO_MADDESI_ID FROM [dbo].[TODVZ_TABLO_MADDESI]`),
            loadTargetIdSet(`SELECT ULKE_ID FROM [dbo].[TODVZ_ULKE]`),
            targetPool.request().query(`SELECT ISTATISTIK_ID, KOD FROM [dbo].[TODVZ_ISTATISTIK]`).catch(() => ({ recordset: [] })),
            targetPool.request().query(`SELECT PARA_ID, KOD FROM [dbo].[TODVZ_PARA]`).catch(() => ({ recordset: [] })),
            pool.request().query(`SELECT PARA_ID, KOD FROM [dbo].[TODVZ_PARA]`).catch(() => ({ recordset: [] })),
        ]);
        const validVezneIds = new Set();
        const targetVezneByKod = new Map();
        for (const row of targetVezneRes.recordset || []) {
            const id = Number(row.VEZNE_ID);
            if (Number.isFinite(id)) {
                validVezneIds.add(id);
                const kod = String(row.KOD || "").trim().toUpperCase();
                if (kod && !targetVezneByKod.has(kod))
                    targetVezneByKod.set(kod, id);
            }
        }
        const sourceVezneKodById = new Map();
        for (const row of sourceVezneRes.recordset || []) {
            const id = Number(row.VEZNE_ID);
            const kod = String(row.KOD || "").trim().toUpperCase();
            if (Number.isFinite(id) && kod)
                sourceVezneKodById.set(id, kod);
        }
        const validCariIds = new Set();
        const targetCariByKod = new Map();
        for (const row of targetCariRes.recordset || []) {
            const id = Number(row.CARI_KART_ID);
            if (Number.isFinite(id)) {
                validCariIds.add(id);
                const kod = String(row.KOD || "").trim().toUpperCase();
                if (kod && !targetCariByKod.has(kod))
                    targetCariByKod.set(kod, id);
            }
        }
        const sourceCariKodById = new Map();
        for (const row of sourceCariRes.recordset || []) {
            const id = Number(row.CARI_KART_ID);
            const kod = String(row.KOD || "").trim().toUpperCase();
            if (Number.isFinite(id) && kod)
                sourceCariKodById.set(id, kod);
        }
        const defaultVezneId = validVezneIds.size > 0 ? Array.from(validVezneIds).sort((a, b) => a - b)[0] : 1;
        const defaultKullaniciId = validKullaniciIds.size > 0 ? Array.from(validKullaniciIds).sort((a, b) => a - b)[0] : 1;
        const safeKullaniciId = validKullaniciIds.has(Number(kullaniciId)) ? Number(kullaniciId) : defaultKullaniciId;
        const validIstatistikIds = new Set();
        const targetIstatistikByKod = new Map();
        for (const row of targetIstatistikRes.recordset || []) {
            const id = Number(row.ISTATISTIK_ID);
            if (Number.isFinite(id)) {
                validIstatistikIds.add(id);
                const kod = String(row.KOD || "").trim().toUpperCase();
                if (kod)
                    targetIstatistikByKod.set(kod, id);
            }
        }
        const validParaIds = new Set();
        const targetParaByKod = new Map();
        for (const row of targetParaRes.recordset || []) {
            const id = Number(row.PARA_ID);
            if (Number.isFinite(id)) {
                validParaIds.add(id);
                const kod = String(row.KOD || "").trim().toUpperCase();
                if (kod)
                    targetParaByKod.set(kod, id);
            }
        }
        const sourceParaKodById = new Map();
        for (const row of sourceParaRes.recordset || []) {
            const id = Number(row.PARA_ID);
            const kod = String(row.KOD || "").trim().toUpperCase();
            if (Number.isFinite(id) && kod)
                sourceParaKodById.set(id, kod);
        }
        const safeCariId = (id) => {
            const n = Number(id);
            return Number.isFinite(n) && n > 0 && validCariIds.has(n) ? n : null;
        };
        const resolveTargetCariId = (srcId) => {
            const n = Number(srcId);
            if (!Number.isFinite(n) || n <= 0)
                return null;
            const kod = sourceCariKodById.get(n);
            if (kod && targetCariByKod.has(kod))
                return targetCariByKod.get(kod);
            return validCariIds.has(n) ? n : null;
        };
        const resolveTargetVezneId = (srcId) => {
            if (srcId !== null && srcId !== undefined && srcId !== "") {
                const n = Number(srcId);
                if (Number.isFinite(n)) {
                    const kod = sourceVezneKodById.get(n);
                    if (kod && targetVezneByKod.has(kod))
                        return targetVezneByKod.get(kod);
                    if (validVezneIds.has(n))
                        return n;
                }
            }
            return defaultVezneId;
        };
        const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        const validGuidOrNull = (v) => {
            const s = String(v ?? "").trim();
            return UUID_RE.test(s) ? s : null;
        };
        const safeTabloId = (id) => {
            const n = Number(id);
            return Number.isFinite(n) && n > 0 && validTabloMaddesiIds.has(n) ? n : null;
        };
        const safeUlkeId = (id) => {
            const n = Number(id);
            return Number.isFinite(n) && n > 0 && validUlkeIds.has(n) ? n : null;
        };
        const trunc = (v, max) => {
            if (v === null || v === undefined)
                return null;
            const s = String(v);
            return s.length > max ? s.slice(0, max) : s;
        };
        const truncStr = (v, max, fallback = "") => {
            const s = v === null || v === undefined ? fallback : String(v);
            return s.length > max ? s.slice(0, max) : s;
        };
        const formatSqlError = (err) => {
            const msg = String(err?.originalError?.info?.message || err?.message || err || "Bilinmeyen aktarım hatası");
            if (msg.includes("FOREIGN KEY") || msg.includes("REFERENCE constraint")) {
                const tblMatch = msg.match(/table "([^"]+)"/);
                const colMatch = msg.match(/column '([^']+)'/);
                return `Hedef veritabanında ilişkili kayıt bulunamadı${tblMatch ? ` (${tblMatch[1]}${colMatch ? `.${colMatch[1]}` : ""})` : ""}: ${msg}`;
            }
            if (msg.includes("String or binary data would be truncated")) {
                return `Metin uzunluğu hedef tablo kolon sınırını aşıyor: ${msg}`;
            }
            if (msg.includes("Cannot insert the value NULL")) {
                return `Zorunlu bir alan boş (NULL) geldi: ${msg}`;
            }
            if (msg.includes("UNIQUE") || msg.includes("duplicate key")) {
                return `Hedef veritabanında aynı anahtar/kayıt zaten mevcut: ${msg}`;
            }
            return msg;
        };
        const resolvedTargetCariId = safeCariId(targetCariKartId);
        const resolvedTargetBankaId = safeCariId(targetBankaHesabiId);
        // 3.6 Arbitraj tablosu, hedef TL para ID ve AKTARIM_BAKIYE_ISLENDI kolon kontrolü
        const [srcArbCheckRes, tgtFlagsRes, tgtTlRes] = await Promise.all([
            pool
                .request()
                .query(`SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ', 'U') IS NOT NULL THEN 1 ELSE 0 END AS hasTbl`)
                .catch(() => ({ recordset: [{ hasTbl: 0 }] })),
            targetPool
                .request()
                .query(`
          SELECT
            CASE WHEN COL_LENGTH('dbo.TODVZ_FIS', 'AKTARIM_BAKIYE_ISLENDI') IS NOT NULL THEN 1 ELSE 0 END AS hasBakiyeIslendiCol,
            CASE WHEN OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ', 'U') IS NOT NULL THEN 1 ELSE 0 END AS hasTargetArbTable,
            CASE WHEN OBJECT_ID('dbo.LKY_FIS_AKTARIM_GELEN', 'U') IS NOT NULL THEN 1 ELSE 0 END AS hasTargetLkyAktarimTable
        `)
                .catch(() => ({ recordset: [{ hasBakiyeIslendiCol: 0, hasTargetArbTable: 0, hasTargetLkyAktarimTable: 0 }] })),
            targetPool
                .request()
                .query(`
          SELECT TOP 1 PARA_ID
          FROM [dbo].[TODVZ_PARA] WITH (NOLOCK)
          WHERE UPPER(LTRIM(RTRIM(ISNULL(KOD, '')))) IN ('TL', 'TRY', 'TRL')
          ORDER BY CASE WHEN PARA_ID = 1 THEN 0 ELSE 1 END, PARA_ID
        `)
                .catch(() => ({ recordset: [] })),
        ]);
        const hasSourceArbTable = Number(srcArbCheckRes.recordset?.[0]?.hasTbl || 0) === 1;
        const hasTargetBakiyeIslendiCol = Number(tgtFlagsRes.recordset?.[0]?.hasBakiyeIslendiCol || 0) === 1;
        const hasTargetArbTable = Number(tgtFlagsRes.recordset?.[0]?.hasTargetArbTable || 0) === 1;
        const hasTargetLkyAktarimTable = Number(tgtFlagsRes.recordset?.[0]?.hasTargetLkyAktarimTable || 0) === 1;
        const targetTlParaId = tgtTlRes.recordset?.[0]?.PARA_ID != null ? Number(tgtTlRes.recordset[0].PARA_ID) : 1;
        const computeSlipDeltaMap = (args) => {
            const deltaMap = new Map();
            const addDelta = (paraId, val) => {
                if (!Number.isFinite(paraId) || paraId <= 0 || !Number.isFinite(val) || Math.abs(val) <= 0.000001)
                    return;
                deltaMap.set(paraId, (deltaMap.get(paraId) || 0) + val * args.sign);
            };
            // 1. Normal fiş satırları (BANKA_HESABI_ID IS NULL)
            for (const ln of args.lines) {
                if (ln.bankaHesabiId != null)
                    continue;
                const miktar = Number(ln.miktar) || 0;
                if (miktar === 0)
                    continue;
                addDelta(ln.paraId, args.tip === 0 ? miktar : -miktar);
            }
            // 2. TL ödeme/tahsilat bacağı (header BANKA_HESABI_ID IS NULL)
            if (args.bankaHesabiId == null) {
                const odeme = Number(args.odemeTutari) || 0;
                if (odeme !== 0) {
                    addDelta(targetTlParaId, args.tip === 1 ? odeme : -odeme);
                }
                // 3. Arbitraj karşı bacakları (döviz + net TL)
                for (const a of args.arbRows) {
                    const yon = String(a.islemYonu || "").trim().toLowerCase();
                    const legTip = yon === "satis" || (yon !== "alis" && args.tip === 0) ? 1 : 0;
                    const miktar = Number(a.miktar) || 0;
                    const tutar = Number(a.tutar) || 0;
                    const masraf = (Number(a.komisyon) || 0) + (Number(a.bmv) || 0) + (Number(a.kmv) || 0);
                    const netTl = legTip === 0 ? tutar - masraf : tutar + masraf;
                    if (a.paraId > 0 && miktar !== 0) {
                        addDelta(a.paraId, legTip === 0 ? miktar : -miktar);
                    }
                    if (netTl !== 0) {
                        addDelta(targetTlParaId, legTip === 1 ? netTl : -netTl);
                    }
                }
            }
            return deltaMap;
        };
        const applyVezneDeltaMap = async (tx, vezneId, deltaMap) => {
            if (!Number.isFinite(vezneId))
                return;
            for (const [pId, delta] of deltaMap.entries()) {
                if (!Number.isFinite(pId) || pId <= 0 || Math.abs(delta) <= 0.000001)
                    continue;
                const bReq = new sql.Request(tx);
                bReq.input("V_ID", sql.Int, vezneId);
                bReq.input("P_ID", sql.Int, pId);
                bReq.input("DELTA", sql.Float, delta);
                await bReq.query(`
          UPDATE [dbo].[TODVZ_VEZNE_BAKIYE]
          SET MIKTAR = ISNULL(MIKTAR, 0) + @DELTA
          WHERE VEZNE_ID = @V_ID AND PARA_ID = @P_ID;
          IF @@ROWCOUNT = 0
            INSERT INTO [dbo].[TODVZ_VEZNE_BAKIYE] (VEZNE_ID, PARA_ID, MIKTAR)
            VALUES (@V_ID, @P_ID, @DELTA);
        `);
            }
        };
        const insertArbitrajRows = async (tx, fisId, arbList) => {
            for (const { arb, targetParaId } of arbList) {
                const insArbReq = new sql.Request(tx);
                const arbCariId = resolvedTargetCariId ?? resolveTargetCariId(arb.CARI_ID);
                const arbCariUnvan = resolvedTargetCariId && targetUnvan ? targetUnvan : arb.CARI_UNVAN;
                const arbVkn = resolvedTargetCariId && targetVkn ? targetVkn : arb.VKN_TCKN;
                insArbReq.input("FIS_ID", sql.Int, fisId);
                insArbReq.input("SATIR_NO", sql.Int, Number(arb.SATIR_NO) || 1);
                insArbReq.input("ISLEM_YONU", sql.VarChar(10), truncStr(arb.ISLEM_YONU, 10, "satis"));
                insArbReq.input("PARA_ID", sql.Int, targetParaId);
                insArbReq.input("PARA_KODU", sql.VarChar(20), trunc(arb.PARA_KODU, 20));
                insArbReq.input("PARA_ADI", sql.VarChar(100), trunc(arb.PARA_ADI, 100));
                insArbReq.input("MIKTAR", sql.Decimal(18, 4), Number(arb.MIKTAR) || 0);
                insArbReq.input("KUR", sql.Decimal(18, 6), Number(arb.KUR) || 0);
                insArbReq.input("TUTAR", sql.Decimal(18, 2), Number(arb.TUTAR) || 0);
                insArbReq.input("KOMISYON_ORANI", sql.Decimal(9, 4), Number(arb.KOMISYON_ORANI) || 0);
                insArbReq.input("KOMISYON", sql.Decimal(18, 2), Number(arb.KOMISYON) || 0);
                insArbReq.input("BMV_ORANI", sql.Decimal(9, 4), Number(arb.BMV_ORANI) || 0);
                insArbReq.input("BMV", sql.Decimal(18, 2), Number(arb.BMV) || 0);
                insArbReq.input("KMV_ORANI", sql.Decimal(9, 4), Number(arb.KMV_ORANI) || 0);
                insArbReq.input("KMV", sql.Decimal(18, 2), Number(arb.KMV) || 0);
                insArbReq.input("IS_MADEN", sql.Bit, arb.IS_MADEN ? 1 : 0);
                insArbReq.input("MILYEM", sql.Int, Number(arb.MILYEM) || 1000);
                insArbReq.input("SERI_NO", sql.VarChar(30), trunc(arb.SERI_NO, 30));
                insArbReq.input("BELGE_NO", sql.VarChar(50), trunc(arb.BELGE_NO, 50));
                insArbReq.input("ETTN", sql.VarChar(50), trunc(arb.ETTN, 50));
                insArbReq.input("GIRIS_KOD", sql.VarChar(20), trunc(arb.GIRIS_KOD, 20));
                insArbReq.input("GIRIS_MIKTAR", sql.Decimal(18, 4), arb.GIRIS_MIKTAR != null ? Number(arb.GIRIS_MIKTAR) || 0 : null);
                insArbReq.input("CIKIS_KOD", sql.VarChar(20), trunc(arb.CIKIS_KOD, 20));
                insArbReq.input("CIKIS_MIKTAR", sql.Decimal(18, 4), arb.CIKIS_MIKTAR != null ? Number(arb.CIKIS_MIKTAR) || 0 : null);
                insArbReq.input("PARITE", sql.Decimal(18, 6), arb.PARITE != null ? Number(arb.PARITE) || 0 : null);
                insArbReq.input("HEDEF_TL_TUTAR", sql.Decimal(18, 2), arb.HEDEF_TL_TUTAR != null ? Number(arb.HEDEF_TL_TUTAR) || 0 : null);
                insArbReq.input("CARI_ID", sql.Int, arbCariId);
                insArbReq.input("CARI_KODU", sql.VarChar(50), resolvedTargetCariId ? null : trunc(arb.CARI_KODU, 50));
                insArbReq.input("CARI_UNVAN", sql.VarChar(250), trunc(arbCariUnvan, 250));
                insArbReq.input("VKN_TCKN", sql.VarChar(50), trunc(arbVkn, 50));
                insArbReq.input("ISTATISTIK_KODU", sql.VarChar(50), trunc(arb.ISTATISTIK_KODU, 50));
                insArbReq.input("DETAY_JSON", sql.NVarChar(sql.MAX), arb.DETAY_JSON != null ? String(arb.DETAY_JSON) : null);
                await insArbReq.query(`
          INSERT INTO [dbo].[TODVZ_FIS_ARBITRAJ] (
            FIS_ID, SATIR_NO, ISLEM_YONU, PARA_ID, PARA_KODU, PARA_ADI,
            MIKTAR, KUR, TUTAR, KOMISYON_ORANI, KOMISYON, BMV_ORANI, BMV,
            KMV_ORANI, KMV, IS_MADEN, MILYEM, SERI_NO, BELGE_NO, ETTN,
            GIRIS_KOD, GIRIS_MIKTAR, CIKIS_KOD, CIKIS_MIKTAR, PARITE,
            HEDEF_TL_TUTAR, CARI_ID, CARI_KODU, CARI_UNVAN, VKN_TCKN,
            ISTATISTIK_KODU, DETAY_JSON, EKLEME_ZAMANI, GUNCELLEME_ZAMANI
          ) VALUES (
            @FIS_ID, @SATIR_NO, @ISLEM_YONU, @PARA_ID, @PARA_KODU, @PARA_ADI,
            @MIKTAR, @KUR, @TUTAR, @KOMISYON_ORANI, @KOMISYON, @BMV_ORANI, @BMV,
            @KMV_ORANI, @KMV, @IS_MADEN, @MILYEM, @SERI_NO, @BELGE_NO, @ETTN,
            @GIRIS_KOD, @GIRIS_MIKTAR, @CIKIS_KOD, @CIKIS_MIKTAR, @PARITE,
            @HEDEF_TL_TUTAR, @CARI_ID, @CARI_KODU, @CARI_UNVAN, @VKN_TCKN,
            @ISTATISTIK_KODU, @DETAY_JSON, GETDATE(), GETDATE()
          )
        `);
            }
        };
        // 4. Perform transfer — HER FİŞ KENDİ İZOLE TRANSACTION'INDA AKTARILIR (tek fişte hata olursa diğerleri etkilenmez)
        let yeniKayit = 0;
        let guncellenen = 0;
        const aktarilanDetaylar = [];
        const hatalar = [];
        for (const slip of sourceSlips) {
            const slipTransaction = new sql.Transaction(targetPool);
            let txStarted = false;
            try {
                // Fetch source lines
                const linesRes = await pool
                    .request()
                    .input("FIS_ID", sql.Int, slip.FIS_ID)
                    .query(`SELECT * FROM [dbo].[TODVZ_FIS_SATIRI] WHERE FIS_ID = @FIS_ID ORDER BY SATIR_NO ASC`);
                const sourceLines = linesRes.recordset || [];
                // Fetch source arbitrage rows (if table exists)
                let sourceArbRows = [];
                if (hasSourceArbTable) {
                    const arbRes = await pool
                        .request()
                        .input("FIS_ID", sql.Int, slip.FIS_ID)
                        .query(`SELECT * FROM [dbo].[TODVZ_FIS_ARBITRAJ] WHERE FIS_ID = @FIS_ID ORDER BY SATIR_NO ASC, ARBITRAJ_ID ASC`);
                    sourceArbRows = arbRes.recordset || [];
                }
                // Resolve target PARA_ID for each line BEFORE starting transaction
                const resolvedLines = [];
                for (const line of sourceLines) {
                    const srcParaId = Number(line.PARA_ID);
                    const srcKod = sourceParaKodById.get(srcParaId);
                    let targetParaId = null;
                    if (srcKod && targetParaByKod.has(srcKod)) {
                        targetParaId = targetParaByKod.get(srcKod);
                    }
                    else if (validParaIds.has(srcParaId)) {
                        targetParaId = srcParaId;
                    }
                    if (!targetParaId) {
                        throw new Error(`Satır #${line.SATIR_NO ?? 1} para birimi (${srcKod || `PARA_ID=${srcParaId}`}) hedef veritabanında (${targetDb}) tanımlı değil.`);
                    }
                    resolvedLines.push({ line, targetParaId });
                }
                // Resolve target PARA_ID for each arbitrage row BEFORE starting transaction
                const resolvedArbRows = [];
                for (const arb of sourceArbRows) {
                    const srcParaId = Number(arb.PARA_ID);
                    const srcKod = String(arb.PARA_KODU || "").trim().toUpperCase() || sourceParaKodById.get(srcParaId);
                    let targetParaId = null;
                    if (srcKod && targetParaByKod.has(srcKod)) {
                        targetParaId = targetParaByKod.get(srcKod);
                    }
                    else if (validParaIds.has(srcParaId)) {
                        targetParaId = srcParaId;
                    }
                    if (!targetParaId) {
                        throw new Error(`Arbitraj satırı #${arb.SATIR_NO ?? 1} para birimi (${srcKod || `PARA_ID=${srcParaId}`}) hedef veritabanında (${targetDb}) tanımlı değil.`);
                    }
                    resolvedArbRows.push({ arb, targetParaId });
                }
                if (resolvedArbRows.length > 0 && !hasTargetArbTable) {
                    throw new Error(`Hedef veritabanında (${targetDb}) TODVZ_FIS_ARBITRAJ tablosu bulunamadı veya oluşturulamadı.`);
                }
                const isArbitrajFlag = Number(slip.IS_ARBITRAJ) === 1 || resolvedArbRows.length > 0 ? 1 : 0;
                const safeVezneId = resolveTargetVezneId(slip.VEZNE_ID);
                // İstatistik kodunu hedef veritabanında doğrudan KOD üzerinden eşleştir (ID'ler farklı DB'lerde farklı olabilir)
                const srcIstKod = String(slip.ISTATISTIK_KOD || "").trim().toUpperCase();
                let safeIstatistikId = null;
                if (srcIstKod && targetIstatistikByKod.has(srcIstKod)) {
                    safeIstatistikId = targetIstatistikByKod.get(srcIstKod);
                }
                else if (!srcIstKod && validIstatistikIds.has(Number(slip.ISTATISTIK_ID))) {
                    safeIstatistikId = Number(slip.ISTATISTIK_ID);
                }
                const safeCariKartId = resolvedTargetCariId ?? resolveTargetCariId(slip.CARI_KART_ID);
                const safeBankaHesabiId = resolvedTargetBankaId ?? resolveTargetCariId(slip.BANKA_HESABI_ID);
                const safeTarih = slip.TARIH || new Date();
                const safeZaman = slip.ZAMAN || safeTarih;
                const sourceGuid = validGuidOrNull(slip.GUID);
                await slipTransaction.begin();
                txStarted = true;
                // Check if exists in target (GUID, KAYNAK_FIS_ID veya SERI_NO+BELGE_NO+TARIH ile)
                const checkReq = new sql.Request(slipTransaction);
                checkReq.input("SOURCE_FIS_ID", sql.Int, slip.FIS_ID);
                checkReq.input("SOURCE_GUID", sql.UniqueIdentifier, sourceGuid);
                checkReq.input("SERI_NO", sql.VarChar(20), truncStr(slip.SERI_NO, 20));
                checkReq.input("BELGE_NO", sql.VarChar(50), truncStr(slip.BELGE_NO, 50));
                checkReq.input("TARIH", sql.DateTime, safeTarih);
                const targetCheckSql = `SELECT TOP 1
            F.FIS_ID, F.VEZNE_ID, F.TIP, ISNULL(F.IPTAL, 0) AS IPTAL,
            F.BANKA_HESABI_ID, ISNULL(F.ODEME_TUTARI, 0) AS ODEME_TUTARI, F.KAYNAK_FIS_ID
            ${hasTargetBakiyeIslendiCol ? ", ISNULL(F.AKTARIM_BAKIYE_ISLENDI, 0) AS BAKIYE_ISLENDI" : ", 1 AS BAKIYE_ISLENDI"}
            ${hasTargetLkyAktarimTable ? ", CASE WHEN EXISTS (SELECT 1 FROM [dbo].[LKY_FIS_AKTARIM_GELEN] L WHERE L.TUR = 'DOVIZ' AND L.HEDEF_ID = F.FIS_ID) THEN 1 ELSE 0 END AS LKY_AKTARIMDA" : ", 0 AS LKY_AKTARIMDA"}
          FROM [dbo].[TODVZ_FIS] F
          WHERE (@SOURCE_GUID IS NOT NULL AND F.GUID = @SOURCE_GUID)
             OR (F.KAYNAK_FIS_ID = @SOURCE_FIS_ID)
             OR (F.SERI_NO = @SERI_NO AND F.BELGE_NO = @BELGE_NO AND CAST(F.TARIH AS DATE) = CAST(@TARIH AS DATE))`;
                const existingRes = await checkReq.query(targetCheckSql);
                const existingTarget = existingRes.recordset && existingRes.recordset.length > 0 ? existingRes.recordset[0] : null;
                const targetFisId = existingTarget ? Number(existingTarget.FIS_ID) : null;
                // Yeni aktarılacak fişin hedef vezne bakiye etkisini hazırla
                const newVezneDeltaMap = computeSlipDeltaMap({
                    tip: Number(slip.TIP) || 0,
                    bankaHesabiId: safeBankaHesabiId,
                    odemeTutari: Number(slip.ODEME_TUTARI) || 0,
                    lines: resolvedLines.map(({ line, targetParaId }) => ({
                        paraId: targetParaId,
                        miktar: Number(line.MIKTAR) || 0,
                        bankaHesabiId: resolveTargetCariId(line.BANKA_HESABI_ID),
                    })),
                    arbRows: resolvedArbRows.map(({ arb, targetParaId }) => ({
                        paraId: targetParaId,
                        islemYonu: String(arb.ISLEM_YONU || ""),
                        miktar: Number(arb.MIKTAR) || 0,
                        tutar: Number(arb.TUTAR) || 0,
                        komisyon: Number(arb.KOMISYON) || 0,
                        bmv: Number(arb.BMV) || 0,
                        kmv: Number(arb.KMV) || 0,
                    })),
                    sign: 1,
                });
                if (targetFisId && existingTarget) {
                    // 0) Hedef fiş iptal edilmişse veya hedef veritabanında GİB'e gönderilmişse üzerine yazma / bakiye ekleme!
                    if (Number(existingTarget.IPTAL || 0) === 1) {
                        throw new Error("Hedef veritabanındaki fiş iptal edilmiş; güncellenmedi ve vezne bakiyesi değiştirilmedi.");
                    }
                    if (await gibeGonderildiMi(targetPool, EVRAK_TURU_DOVIZ, targetFisId)) {
                        throw new Error("Hedef veritabanındaki fişin e-Belgesi GİB'e gönderilmiş; üzerine yazılmadı.");
                    }
                    // 1) Önceki hedef fişin vezne bakiye etkisini geri al (daha önce bakiye işlendiyse, Ctrl+Alt+Z ile aktarıldıysa veya yerel fiş ise)
                    const prevVezneId = existingTarget.VEZNE_ID != null ? Number(existingTarget.VEZNE_ID) : null;
                    const prevHadBalanceApplied = existingTarget.KAYNAK_FIS_ID == null ||
                        Number(existingTarget.BAKIYE_ISLENDI || 0) === 1 ||
                        Number(existingTarget.LKY_AKTARIMDA || 0) === 1;
                    if (prevVezneId != null && Number.isFinite(prevVezneId) && prevHadBalanceApplied) {
                        const oldLinesRes = await new sql.Request(slipTransaction)
                            .input("TARGET_FIS_ID", sql.Int, targetFisId)
                            .query(`SELECT PARA_ID, MIKTAR, BANKA_HESABI_ID FROM [dbo].[TODVZ_FIS_SATIRI] WHERE FIS_ID = @TARGET_FIS_ID`);
                        let oldArbRows = [];
                        if (hasTargetArbTable) {
                            const oldArbRes = await new sql.Request(slipTransaction)
                                .input("TARGET_FIS_ID", sql.Int, targetFisId)
                                .query(`SELECT PARA_ID, ISLEM_YONU, MIKTAR, TUTAR, KOMISYON, BMV, KMV FROM [dbo].[TODVZ_FIS_ARBITRAJ] WHERE FIS_ID = @TARGET_FIS_ID`);
                            oldArbRows = oldArbRes.recordset || [];
                        }
                        const reverseDeltaMap = computeSlipDeltaMap({
                            tip: Number(existingTarget.TIP) || 0,
                            bankaHesabiId: existingTarget.BANKA_HESABI_ID != null ? Number(existingTarget.BANKA_HESABI_ID) : null,
                            odemeTutari: Number(existingTarget.ODEME_TUTARI) || 0,
                            lines: (oldLinesRes.recordset || []).map((r) => ({
                                paraId: Number(r.PARA_ID) || 0,
                                miktar: Number(r.MIKTAR) || 0,
                                bankaHesabiId: r.BANKA_HESABI_ID != null ? Number(r.BANKA_HESABI_ID) : null,
                            })),
                            arbRows: oldArbRows.map((a) => ({
                                paraId: Number(a.PARA_ID) || 0,
                                islemYonu: String(a.ISLEM_YONU || ""),
                                miktar: Number(a.MIKTAR) || 0,
                                tutar: Number(a.TUTAR) || 0,
                                komisyon: Number(a.KOMISYON) || 0,
                                bmv: Number(a.BMV) || 0,
                                kmv: Number(a.KMV) || 0,
                            })),
                            sign: -1,
                        });
                        await applyVezneDeltaMap(slipTransaction, prevVezneId, reverseDeltaMap);
                    }
                    // UPDATE EXISTING IN TARGET
                    const updateReq = new sql.Request(slipTransaction);
                    updateReq.input("TARGET_FIS_ID", sql.Int, targetFisId);
                    updateReq.input("VEZNE_ID", sql.Int, safeVezneId);
                    updateReq.input("TIP", sql.TinyInt, Number(slip.TIP) || 0);
                    updateReq.input("TARIH", sql.DateTime, safeTarih);
                    updateReq.input("ZAMAN", sql.DateTime, safeZaman);
                    updateReq.input("SERI_NO", sql.VarChar(20), truncStr(slip.SERI_NO, 20));
                    updateReq.input("BELGE_NO", sql.VarChar(50), truncStr(slip.BELGE_NO, 50));
                    updateReq.input("GELIS_NEDENI", sql.VarChar(200), truncStr(slip.GELIS_NEDENI, 200, ""));
                    updateReq.input("KUR_TURU", sql.TinyInt, Number(slip.KUR_TURU) || 0);
                    updateReq.input("ISTATISTIK_ID", sql.Int, safeIstatistikId);
                    updateReq.input("CARI_KART_ID", sql.Int, safeCariKartId);
                    updateReq.input("BANKA_HESABI_ID", sql.Int, safeBankaHesabiId);
                    updateReq.input("UNVAN", sql.VarChar(200), truncStr((resolvedTargetCariId ? targetUnvan : null) || slip.UNVAN, 200));
                    updateReq.input("VERGI_KIMLIK_NO", sql.VarChar(50), truncStr((resolvedTargetCariId ? targetVkn : null) || slip.VERGI_KIMLIK_NO, 50));
                    updateReq.input("TOPLAM_TUTAR", sql.Float, Number(slip.TOPLAM_TUTAR) || 0);
                    updateReq.input("YUVARLAMA", sql.Float, Number(slip.YUVARLAMA) || 0);
                    updateReq.input("ODEME_TUTARI", sql.Float, Number(slip.ODEME_TUTARI) || 0);
                    updateReq.input("IS_ARBITRAJ", sql.Bit, isArbitrajFlag);
                    updateReq.input("MERKEZ_USD_KURU", sql.Float, Number(slip.MERKEZ_USD_KURU) || 1.0);
                    updateReq.input("GISE_USD_KURU", sql.Float, Number(slip.GISE_USD_KURU) || 1.0);
                    updateReq.input("KAYNAK_FIS_ID", sql.Int, slip.FIS_ID);
                    updateReq.input("KULLANICI_ID", sql.Int, safeKullaniciId);
                    await updateReq.query(`
            UPDATE [dbo].[TODVZ_FIS] SET
              VEZNE_ID = @VEZNE_ID,
              TIP = @TIP,
              TARIH = @TARIH,
              ZAMAN = @ZAMAN,
              SERI_NO = @SERI_NO,
              BELGE_NO = @BELGE_NO,
              GELIS_NEDENI = @GELIS_NEDENI,
              KUR_TURU = @KUR_TURU,
              ISTATISTIK_ID = @ISTATISTIK_ID,
              CARI_KART_ID = @CARI_KART_ID,
              BANKA_HESABI_ID = @BANKA_HESABI_ID,
              UNVAN = @UNVAN,
              VERGI_KIMLIK_NO = @VERGI_KIMLIK_NO,
              TOPLAM_TUTAR = @TOPLAM_TUTAR,
              YUVARLAMA = @YUVARLAMA,
              ODEME_TUTARI = @ODEME_TUTARI,
              IS_ARBITRAJ = @IS_ARBITRAJ,
              MERKEZ_USD_KURU = @MERKEZ_USD_KURU,
              GISE_USD_KURU = @GISE_USD_KURU,
              KAYNAK_FIS_ID = @KAYNAK_FIS_ID,
              ${hasTargetBakiyeIslendiCol ? "AKTARIM_BAKIYE_ISLENDI = 1," : ""}
              GUNCELLEYEN_ID = @KULLANICI_ID,
              GUNCELLEME_ZAMANI = GETDATE()
            WHERE FIS_ID = @TARGET_FIS_ID
          `);
                    // Delete old lines in target and re-insert
                    const delLinesReq = new sql.Request(slipTransaction);
                    delLinesReq.input("TARGET_FIS_ID", sql.Int, targetFisId);
                    await delLinesReq.query(`DELETE FROM [dbo].[TODVZ_FIS_SATIRI] WHERE FIS_ID = @TARGET_FIS_ID`);
                    for (const { line, targetParaId } of resolvedLines) {
                        const insLineReq = new sql.Request(slipTransaction);
                        insLineReq.input("FIS_ID", sql.Int, targetFisId);
                        insLineReq.input("SATIR_NO", sql.Int, Number(line.SATIR_NO) || 0);
                        insLineReq.input("PARA_ID", sql.Int, targetParaId);
                        insLineReq.input("MIKTAR", sql.Float, Number(line.MIKTAR) || 0);
                        insLineReq.input("KUR", sql.Float, Number(line.KUR) || 0);
                        insLineReq.input("ISCILIK", sql.Float, Number(line.ISCILIK) || 0);
                        insLineReq.input("GISE_KURU", sql.Float, Number(line.GISE_KURU) || 1.0);
                        insLineReq.input("TUTAR", sql.Float, Number(line.TUTAR) || 0);
                        insLineReq.input("KOMISYON_ORANI", sql.Float, Number(line.KOMISYON_ORANI) || 0);
                        insLineReq.input("KOMISYON", sql.Float, Number(line.KOMISYON) || 0);
                        insLineReq.input("BMV_ORANI", sql.Float, Number(line.BMV_ORANI) || 0);
                        insLineReq.input("BMV", sql.Float, Number(line.BMV) || 0);
                        insLineReq.input("KMV_ORANI", sql.Float, Number(line.KMV_ORANI) || 0);
                        insLineReq.input("KMV", sql.Float, Number(line.KMV) || 0);
                        insLineReq.input("KDV_ORANI", sql.Float, Number(line.KDV_ORANI) || 0);
                        insLineReq.input("KDV", sql.Float, Number(line.KDV) || 0);
                        insLineReq.input("BANKA_HESABI_ID", sql.Int, resolveTargetCariId(line.BANKA_HESABI_ID));
                        insLineReq.input("SERI_NO", sql.VarChar(20), truncStr(line.SERI_NO, 20));
                        insLineReq.input("BELGE_NO", sql.VarChar(50), truncStr(line.BELGE_NO, 50));
                        insLineReq.input("ETTN", sql.UniqueIdentifier, validGuidOrNull(line.ETTN));
                        await insLineReq.query(`
              INSERT INTO [dbo].[TODVZ_FIS_SATIRI] (
                FIS_ID, SATIR_NO, PARA_ID, MIKTAR, KUR, ISCILIK, GISE_KURU, TUTAR,
                KOMISYON_ORANI, KOMISYON, BMV_ORANI, BMV, KMV_ORANI, KMV, KDV_ORANI, KDV,
                BANKA_HESABI_ID, SERI_NO, BELGE_NO, ETTN
              ) VALUES (
                @FIS_ID, @SATIR_NO, @PARA_ID, @MIKTAR, @KUR, @ISCILIK, @GISE_KURU, @TUTAR,
                @KOMISYON_ORANI, @KOMISYON, @BMV_ORANI, @BMV, @KMV_ORANI, @KMV, @KDV_ORANI, @KDV,
                @BANKA_HESABI_ID, @SERI_NO, @BELGE_NO, ISNULL(@ETTN, NEWID())
              )
            `);
                    }
                    // Delete old arbitrage rows in target and re-insert all source arbitrage rows
                    if (hasTargetArbTable) {
                        await new sql.Request(slipTransaction)
                            .input("TARGET_FIS_ID", sql.Int, targetFisId)
                            .query(`DELETE FROM [dbo].[TODVZ_FIS_ARBITRAJ] WHERE FIS_ID = @TARGET_FIS_ID`);
                        if (resolvedArbRows.length > 0) {
                            await insertArbitrajRows(slipTransaction, targetFisId, resolvedArbRows);
                        }
                    }
                    // Yeni vezne bakiyesini hedef TODVZ_VEZNE_BAKIYE tablosuna işle
                    await applyVezneDeltaMap(slipTransaction, safeVezneId, newVezneDeltaMap);
                    await slipTransaction.commit();
                    txStarted = false;
                    // Mark source slip as transferred (kaynak DB havuzunda)
                    await pool
                        .request()
                        .input("SOURCE_FIS_ID", sql.Int, slip.FIS_ID)
                        .query(`
              UPDATE [dbo].[TODVZ_FIS]
              SET AKTARILDI = 1, AKTARIM_TARIHI = GETDATE()
              WHERE FIS_ID = @SOURCE_FIS_ID
            `);
                    guncellenen++;
                    aktarilanDetaylar.push({
                        fisId: Number(slip.FIS_ID),
                        seriNo: slip.SERI_NO,
                        belgeNo: slip.BELGE_NO,
                        tarih: slip.TARIH ? new Date(slip.TARIH).toLocaleDateString("tr-TR") : "",
                        tip: slip.TIP,
                        unvan: slip.UNVAN,
                        durum: "guncellendi",
                    });
                }
                else {
                    // INSERT NEW INTO TARGET
                    const insReq = new sql.Request(slipTransaction);
                    insReq.input("VEZNE_ID", sql.Int, safeVezneId);
                    insReq.input("TIP", sql.TinyInt, Number(slip.TIP) || 0);
                    insReq.input("TARIH", sql.DateTime, safeTarih);
                    insReq.input("ZAMAN", sql.DateTime, safeZaman);
                    insReq.input("SERI_NO", sql.VarChar(20), truncStr(slip.SERI_NO, 20));
                    insReq.input("BELGE_NO", sql.VarChar(50), truncStr(slip.BELGE_NO, 50));
                    insReq.input("GELIS_NEDENI", sql.VarChar(200), truncStr(slip.GELIS_NEDENI, 200, ""));
                    insReq.input("KUR_TURU", sql.TinyInt, Number(slip.KUR_TURU) || 0);
                    insReq.input("ISTATISTIK_ID", sql.Int, safeIstatistikId);
                    insReq.input("CARI_KART_ID", sql.Int, safeCariKartId);
                    insReq.input("BANKA_HESABI_ID", sql.Int, safeBankaHesabiId);
                    insReq.input("UNVAN", sql.VarChar(200), truncStr((resolvedTargetCariId ? targetUnvan : null) || slip.UNVAN, 200));
                    insReq.input("KISILIK_TIPI", sql.TinyInt, Number(slip.KISILIK_TIPI) || 0);
                    insReq.input("UYRUK_ID", sql.Int, safeUlkeId(slip.UYRUK_ID));
                    insReq.input("ULKE_ID", sql.Int, safeUlkeId(slip.ULKE_ID));
                    insReq.input("HUKUKI_YAPI_ID", sql.Int, safeTabloId(slip.HUKUKI_YAPI_ID));
                    insReq.input("VERGI_DAIRESI_ID", sql.Int, safeTabloId(slip.VERGI_DAIRESI_ID));
                    insReq.input("VERGI_KIMLIK_NO", sql.VarChar(50), truncStr((resolvedTargetCariId ? targetVkn : null) || slip.VERGI_KIMLIK_NO, 50));
                    insReq.input("BABA_ADI", sql.VarChar(100), trunc(slip.BABA_ADI, 100));
                    insReq.input("ADRES", sql.VarChar(500), trunc(slip.ADRES, 500));
                    insReq.input("ILCE_ID", sql.Int, safeTabloId(slip.ILCE_ID));
                    insReq.input("POSTA_KODU_ID", sql.Int, safeTabloId(slip.POSTA_KODU_ID));
                    insReq.input("IL_ID", sql.Int, safeTabloId(slip.IL_ID));
                    insReq.input("VEKIL_TURU", sql.TinyInt, slip.VEKIL_TURU ?? null);
                    insReq.input("VEKIL_KISILIK_TIPI", sql.TinyInt, slip.VEKIL_KISILIK_TIPI ?? null);
                    insReq.input("VEKIL_ADI", sql.VarChar(100), trunc(slip.VEKIL_ADI, 100));
                    insReq.input("VEKIL_KIMLIK_NO", sql.VarChar(50), trunc(slip.VEKIL_KIMLIK_NO, 50));
                    insReq.input("TOPLAM_TUTAR", sql.Float, Number(slip.TOPLAM_TUTAR) || 0);
                    insReq.input("YUVARLAMA", sql.Float, Number(slip.YUVARLAMA) || 0);
                    insReq.input("ODEME_TUTARI", sql.Float, Number(slip.ODEME_TUTARI) || 0);
                    insReq.input("PASAPORT_NO", sql.VarChar(50), trunc(slip.PASAPORT_NO, 50));
                    insReq.input("EPOSTA", sql.VarChar(100), trunc(slip.EPOSTA, 100));
                    insReq.input("TELEFON_NO", sql.VarChar(50), trunc(slip.TELEFON_NO, 50));
                    insReq.input("DOGUM_TARIHI", sql.DateTime, slip.DOGUM_TARIHI || null);
                    insReq.input("KIMLIK_SERI_NO", sql.VarChar(50), trunc(slip.KIMLIK_SERI_NO, 50));
                    insReq.input("ANNE_ADI", sql.VarChar(100), trunc(slip.ANNE_ADI, 100));
                    insReq.input("DOGUM_YERI", sql.VarChar(100), trunc(slip.DOGUM_YERI, 100));
                    insReq.input("MESLEK_ID", sql.Int, safeTabloId(slip.MESLEK_ID));
                    insReq.input("KIMLIK_GECERLILIK_TARIHI", sql.DateTime, slip.KIMLIK_GECERLILIK_TARIHI || null);
                    insReq.input("KIMLIK_BELGE_TURU", sql.TinyInt, Number(slip.KIMLIK_BELGE_TURU) || 0);
                    insReq.input("DERNEK_AMACI", sql.VarChar(200), trunc(slip.DERNEK_AMACI, 200));
                    insReq.input("YETKILI_KISI", sql.VarChar(200), trunc(slip.YETKILI_KISI, 200));
                    insReq.input("YETKILI_KISI_ID", sql.Int, resolveTargetCariId(slip.YETKILI_KISI_ID));
                    insReq.input("BELGE_TURU", sql.TinyInt, Number(slip.BELGE_TURU) || 0);
                    insReq.input("KMV_UYGULAMA_SEKLI", sql.TinyInt, Number(slip.KMV_UYGULAMA_SEKLI) || 0);
                    insReq.input("KIMLIK_KAYNAGI", sql.VarChar(100), trunc(slip.KIMLIK_KAYNAGI, 100));
                    insReq.input("POSTA_KODU", sql.VarChar(20), trunc(slip.POSTA_KODU, 20));
                    insReq.input("ILCE", sql.VarChar(100), trunc(slip.ILCE, 100));
                    insReq.input("IL", sql.VarChar(100), trunc(slip.IL, 100));
                    insReq.input("IS_ARBITRAJ", sql.Bit, isArbitrajFlag);
                    insReq.input("MERKEZ_USD_KURU", sql.Float, Number(slip.MERKEZ_USD_KURU) || 1.0);
                    insReq.input("GISE_USD_KURU", sql.Float, Number(slip.GISE_USD_KURU) || 1.0);
                    insReq.input("KAYNAK_FIS_ID", sql.Int, slip.FIS_ID);
                    insReq.input("KULLANICI_ID", sql.Int, safeKullaniciId);
                    insReq.input("GUID", sql.UniqueIdentifier, sourceGuid);
                    const insRes = await insReq.query(`
            INSERT INTO [dbo].[TODVZ_FIS] (
              VEZNE_ID, TIP, TARIH, ZAMAN, SERI_NO, BELGE_NO, GELIS_NEDENI, KUR_TURU,
              ISTATISTIK_ID, CARI_KART_ID, BANKA_HESABI_ID, UNVAN, KISILIK_TIPI, UYRUK_ID,
              ULKE_ID, HUKUKI_YAPI_ID, VERGI_DAIRESI_ID, VERGI_KIMLIK_NO, BABA_ADI, ADRES,
              ILCE_ID, POSTA_KODU_ID, IL_ID, VEKIL_TURU, VEKIL_KISILIK_TIPI, VEKIL_ADI,
              VEKIL_KIMLIK_NO, TOPLAM_TUTAR, YUVARLAMA, ODEME_TUTARI, PASAPORT_NO, EPOSTA,
              TELEFON_NO, DOGUM_TARIHI, KIMLIK_SERI_NO, ANNE_ADI, DOGUM_YERI, MESLEK_ID,
              KIMLIK_GECERLILIK_TARIHI, KIMLIK_BELGE_TURU, DERNEK_AMACI, YETKILI_KISI,
              YETKILI_KISI_ID, BELGE_TURU, E_FATURA_ETTN, KMV_UYGULAMA_SEKLI, KIMLIK_KAYNAGI,
              POSTA_KODU, ILCE, IL, IS_ARBITRAJ, MERKEZ_USD_KURU, GISE_USD_KURU, KAYNAK_FIS_ID,
              ${hasTargetBakiyeIslendiCol ? "AKTARIM_BAKIYE_ISLENDI," : ""}
              AKTARILDI, EKLEYEN_ID, EKLEME_ZAMANI, GUNCELLEYEN_ID, GUNCELLEME_ZAMANI, GUID
            ) VALUES (
              @VEZNE_ID, @TIP, @TARIH, @ZAMAN, @SERI_NO, @BELGE_NO, @GELIS_NEDENI, @KUR_TURU,
              @ISTATISTIK_ID, @CARI_KART_ID, @BANKA_HESABI_ID, @UNVAN, @KISILIK_TIPI, @UYRUK_ID,
              @ULKE_ID, @HUKUKI_YAPI_ID, @VERGI_DAIRESI_ID, @VERGI_KIMLIK_NO, @BABA_ADI, @ADRES,
              @ILCE_ID, @POSTA_KODU_ID, @IL_ID, @VEKIL_TURU, @VEKIL_KISILIK_TIPI, @VEKIL_ADI,
              @VEKIL_KIMLIK_NO, @TOPLAM_TUTAR, @YUVARLAMA, @ODEME_TUTARI, @PASAPORT_NO, @EPOSTA,
              @TELEFON_NO, @DOGUM_TARIHI, @KIMLIK_SERI_NO, @ANNE_ADI, @DOGUM_YERI, @MESLEK_ID,
              @KIMLIK_GECERLILIK_TARIHI, @KIMLIK_BELGE_TURU, @DERNEK_AMACI, @YETKILI_KISI,
              @YETKILI_KISI_ID, @BELGE_TURU, NEWID(), @KMV_UYGULAMA_SEKLI, @KIMLIK_KAYNAGI,
              @POSTA_KODU, @ILCE, @IL, @IS_ARBITRAJ, @MERKEZ_USD_KURU, @GISE_USD_KURU, @KAYNAK_FIS_ID,
              ${hasTargetBakiyeIslendiCol ? "1," : ""}
              0, @KULLANICI_ID, GETDATE(), @KULLANICI_ID, GETDATE(), ISNULL(@GUID, NEWID())
            );
            SELECT SCOPE_IDENTITY() AS newFisId;
          `);
                    const newTargetFisId = Number(insRes.recordset?.[0]?.newFisId);
                    if (!Number.isFinite(newTargetFisId) || newTargetFisId <= 0) {
                        throw new Error("Hedef veritabanında yeni fiş ID'si alınamadı.");
                    }
                    for (const { line, targetParaId } of resolvedLines) {
                        const insLineReq = new sql.Request(slipTransaction);
                        insLineReq.input("FIS_ID", sql.Int, newTargetFisId);
                        insLineReq.input("SATIR_NO", sql.Int, Number(line.SATIR_NO) || 0);
                        insLineReq.input("PARA_ID", sql.Int, targetParaId);
                        insLineReq.input("MIKTAR", sql.Float, Number(line.MIKTAR) || 0);
                        insLineReq.input("KUR", sql.Float, Number(line.KUR) || 0);
                        insLineReq.input("ISCILIK", sql.Float, Number(line.ISCILIK) || 0);
                        insLineReq.input("GISE_KURU", sql.Float, Number(line.GISE_KURU) || 1.0);
                        insLineReq.input("TUTAR", sql.Float, Number(line.TUTAR) || 0);
                        insLineReq.input("KOMISYON_ORANI", sql.Float, Number(line.KOMISYON_ORANI) || 0);
                        insLineReq.input("KOMISYON", sql.Float, Number(line.KOMISYON) || 0);
                        insLineReq.input("BMV_ORANI", sql.Float, Number(line.BMV_ORANI) || 0);
                        insLineReq.input("BMV", sql.Float, Number(line.BMV) || 0);
                        insLineReq.input("KMV_ORANI", sql.Float, Number(line.KMV_ORANI) || 0);
                        insLineReq.input("KMV", sql.Float, Number(line.KMV) || 0);
                        insLineReq.input("KDV_ORANI", sql.Float, Number(line.KDV_ORANI) || 0);
                        insLineReq.input("KDV", sql.Float, Number(line.KDV) || 0);
                        insLineReq.input("BANKA_HESABI_ID", sql.Int, resolveTargetCariId(line.BANKA_HESABI_ID));
                        insLineReq.input("SERI_NO", sql.VarChar(20), truncStr(line.SERI_NO, 20));
                        insLineReq.input("BELGE_NO", sql.VarChar(50), truncStr(line.BELGE_NO, 50));
                        insLineReq.input("ETTN", sql.UniqueIdentifier, validGuidOrNull(line.ETTN));
                        await insLineReq.query(`
              INSERT INTO [dbo].[TODVZ_FIS_SATIRI] (
                FIS_ID, SATIR_NO, PARA_ID, MIKTAR, KUR, ISCILIK, GISE_KURU, TUTAR,
                KOMISYON_ORANI, KOMISYON, BMV_ORANI, BMV, KMV_ORANI, KMV, KDV_ORANI, KDV,
                BANKA_HESABI_ID, SERI_NO, BELGE_NO, ETTN
              ) VALUES (
                @FIS_ID, @SATIR_NO, @PARA_ID, @MIKTAR, @KUR, @ISCILIK, @GISE_KURU, @TUTAR,
                @KOMISYON_ORANI, @KOMISYON, @BMV_ORANI, @BMV, @KMV_ORANI, @KMV, @KDV_ORANI, @KDV,
                @BANKA_HESABI_ID, @SERI_NO, @BELGE_NO, ISNULL(@ETTN, NEWID())
              )
            `);
                    }
                    // Insert arbitrage rows for new slip
                    if (hasTargetArbTable && resolvedArbRows.length > 0) {
                        await insertArbitrajRows(slipTransaction, newTargetFisId, resolvedArbRows);
                    }
                    // Yeni vezne bakiyesini hedef TODVZ_VEZNE_BAKIYE tablosuna işle
                    await applyVezneDeltaMap(slipTransaction, safeVezneId, newVezneDeltaMap);
                    await slipTransaction.commit();
                    txStarted = false;
                    // Mark source slip as transferred (kaynak DB havuzunda)
                    await pool
                        .request()
                        .input("SOURCE_FIS_ID", sql.Int, slip.FIS_ID)
                        .query(`
              UPDATE [dbo].[TODVZ_FIS]
              SET AKTARILDI = 1, AKTARIM_TARIHI = GETDATE()
              WHERE FIS_ID = @SOURCE_FIS_ID
            `);
                    yeniKayit++;
                    aktarilanDetaylar.push({
                        fisId: Number(slip.FIS_ID),
                        seriNo: slip.SERI_NO,
                        belgeNo: slip.BELGE_NO,
                        tarih: slip.TARIH ? new Date(slip.TARIH).toLocaleDateString("tr-TR") : "",
                        tip: slip.TIP,
                        unvan: slip.UNVAN,
                        durum: "eklendi",
                    });
                }
            }
            catch (slipErr) {
                if (txStarted) {
                    await slipTransaction.rollback().catch(() => undefined);
                }
                const detayHata = formatSqlError(slipErr);
                logger.warn(`[Fiş Aktarma] Fiş #${slip.FIS_ID} aktarılamadı: ${detayHata}`);
                hatalar.push({
                    fisId: Number(slip.FIS_ID),
                    seriNo: slip.SERI_NO || undefined,
                    belgeNo: slip.BELGE_NO || undefined,
                    tarih: slip.TARIH ? new Date(slip.TARIH).toLocaleDateString("tr-TR") : undefined,
                    unvan: slip.UNVAN || undefined,
                    hata: detayHata,
                });
            }
        }
        const aktarilanToplam = yeniKayit + guncellenen;
        const message = hatalar.length > 0
            ? `${aktarilanToplam} adet fiş aktarıldı (${yeniKayit} yeni, ${guncellenen} güncelleme), ${hatalar.length} adet fiş aktarılamadı.`
            : `✅ Başarılı: ${aktarilanToplam} adet döviz fişi aktarıldı (${yeniKayit} yeni kayıt, ${guncellenen} güncelleme).${targetUnvan ? ` Fişler "${targetUnvan}" hesabına işlendi.` : ""}`;
        return {
            success: hatalar.length === 0 || aktarilanToplam > 0,
            toplamIstek: sourceSlips.length,
            aktarilanSayisi: aktarilanToplam,
            yeniEklenenSayisi: yeniKayit,
            guncellenenSayisi: guncellenen,
            hatalar,
            aktarilanToplam,
            yeniKayit,
            guncellenen,
            aktarilanDetaylar,
            message,
        };
    }
    /**
     * Seçili fişlerde kullanılan para birimlerinden hedef veritabanında eksik olanları kontrol eder.
     */
    static async getAktarmaEksikParalar(params, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        const currentDb = (dbContext?.dbName || "").trim().toLowerCase();
        const tanimRes = await pool.request().query("SELECT TOP 1 * FROM [dbo].[TODVZ_TANIM]");
        const tanim = tanimRes.recordset?.[0] || {};
        const targetDb = await DovizFisSqlRepository.aktarmaHedefi(tanim, params.hedefVeritabani, dbContext?.dbName);
        if (!targetDb || (currentDb && targetDb.toLowerCase() === currentDb)) {
            throw ApiError.badRequest("Aktif çalışılan veritabanı hedef olarak seçilemez.");
        }
        const targetPool = await DovizFisSqlRepository.getTargetDbPool(targetDb, dbContext);
        const [sourceParaRes, targetParaRes] = await Promise.all([
            pool.request().query("SELECT PARA_ID, KOD, AD FROM [dbo].[TODVZ_PARA] ORDER BY PARA_ID"),
            targetPool.request().query("SELECT PARA_ID, KOD FROM [dbo].[TODVZ_PARA]"),
        ]);
        const sourceParaById = new Map();
        for (const r of sourceParaRes.recordset || []) {
            const id = Number(r.PARA_ID);
            if (Number.isFinite(id)) {
                sourceParaById.set(id, {
                    paraId: id,
                    kod: String(r.KOD || "").trim(),
                    ad: String(r.AD || "").trim(),
                });
            }
        }
        const targetParaIds = new Set();
        const targetParaKods = new Set();
        for (const r of targetParaRes.recordset || []) {
            const id = Number(r.PARA_ID);
            if (Number.isFinite(id))
                targetParaIds.add(id);
            const kod = String(r.KOD || "").trim().toUpperCase();
            if (kod)
                targetParaKods.add(kod);
        }
        // Seçili fişlerde geçen PARA_ID'leri topla
        const usedParaIds = new Set();
        const uniqueFisIds = Array.from(new Set((params.fisIdler || []).map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0)));
        if (uniqueFisIds.length > 0) {
            const hasArbTblRes = await pool
                .request()
                .query(`SELECT CASE WHEN OBJECT_ID('dbo.TODVZ_FIS_ARBITRAJ', 'U') IS NOT NULL THEN 1 ELSE 0 END AS hasTbl`)
                .catch(() => ({ recordset: [{ hasTbl: 0 }] }));
            const hasArbTbl = Number(hasArbTblRes.recordset?.[0]?.hasTbl || 0) === 1;
            const CHUNK = 500;
            for (let i = 0; i < uniqueFisIds.length; i += CHUNK) {
                const chunk = uniqueFisIds.slice(i, i + CHUNK);
                const r = await pool
                    .request()
                    .query(`SELECT DISTINCT PARA_ID FROM [dbo].[TODVZ_FIS_SATIRI] WHERE FIS_ID IN (${chunk.join(",")})`);
                for (const row of r.recordset || []) {
                    const pid = Number(row.PARA_ID);
                    if (Number.isFinite(pid))
                        usedParaIds.add(pid);
                }
                if (hasArbTbl) {
                    const rArb = await pool
                        .request()
                        .query(`SELECT DISTINCT PARA_ID FROM [dbo].[TODVZ_FIS_ARBITRAJ] WHERE FIS_ID IN (${chunk.join(",")}) AND ISNULL(PARA_ID, 0) > 0`);
                    for (const row of rArb.recordset || []) {
                        const pid = Number(row.PARA_ID);
                        if (Number.isFinite(pid))
                            usedParaIds.add(pid);
                    }
                }
            }
        }
        else {
            for (const id of sourceParaById.keys()) {
                usedParaIds.add(id);
            }
        }
        const tumEksikParalar = [];
        for (const [pid, src] of sourceParaById.entries()) {
            const kodUpper = (src.kod || "").toUpperCase();
            const hasByKod = Boolean(kodUpper) && targetParaKods.has(kodUpper);
            const hasById = targetParaIds.has(pid);
            if (!hasByKod && !hasById) {
                tumEksikParalar.push({
                    paraId: pid,
                    kod: src.kod || `#${pid}`,
                    ad: src.ad || "",
                });
            }
        }
        tumEksikParalar.sort((a, b) => a.paraId - b.paraId);
        const eksikParalar = [];
        for (const pid of usedParaIds) {
            const src = sourceParaById.get(pid);
            const kodUpper = (src?.kod || "").toUpperCase();
            const hasByKod = Boolean(kodUpper) && targetParaKods.has(kodUpper);
            const hasById = targetParaIds.has(pid);
            if (!hasByKod && !hasById) {
                eksikParalar.push({
                    paraId: pid,
                    kod: src?.kod || `#${pid}`,
                    ad: src?.ad || "",
                });
            }
        }
        eksikParalar.sort((a, b) => a.paraId - b.paraId);
        return {
            hedefVeritabani: targetDb,
            eksikParalar,
            tumEksikParalar,
            toplamKaynakPara: sourceParaById.size,
        };
    }
    /**
     * Kaynak veritabanındaki tüm para birimlerini (TODVZ_PARA) aynı PARA_ID ve KOD ile hedef veritabanına kopyalar.
     */
    static async paralariAktar(params, dbContext) {
        const pool = await getDbPool(dbContext?.dbServer, dbContext?.dbName);
        const currentDb = (dbContext?.dbName || "").trim().toLowerCase();
        const tanimRes = await pool.request().query("SELECT TOP 1 * FROM [dbo].[TODVZ_TANIM]");
        const tanim = tanimRes.recordset?.[0] || {};
        const targetDb = await DovizFisSqlRepository.aktarmaHedefi(tanim, params.hedefVeritabani, dbContext?.dbName);
        if (!targetDb || (currentDb && targetDb.toLowerCase() === currentDb)) {
            throw ApiError.badRequest("Aktif çalışılan veritabanına para aktarımı yapılamaz.");
        }
        const targetPool = await DovizFisSqlRepository.getTargetDbPool(targetDb, dbContext);
        // Kaynak ve hedef TODVZ_PARA tablolarının ortak (computed olmayan) kolonlarını dinamik bul
        const [srcColsRes, tgtColsRes, srcRowsRes, tgtExistingRes] = await Promise.all([
            pool.request().query(`
        SELECT c.name, c.is_identity
        FROM sys.columns c
        WHERE c.object_id = OBJECT_ID('dbo.TODVZ_PARA') AND c.is_computed = 0
        ORDER BY c.column_id
      `),
            targetPool.request().query(`
        SELECT c.name, c.is_identity, TYPE_NAME(c.system_type_id) AS sys_type
        FROM sys.columns c
        WHERE c.object_id = OBJECT_ID('dbo.TODVZ_PARA') AND c.is_computed = 0
        ORDER BY c.column_id
      `),
            pool.request().query("SELECT * FROM [dbo].[TODVZ_PARA] ORDER BY PARA_ID"),
            targetPool.request().query("SELECT PARA_ID, KOD FROM [dbo].[TODVZ_PARA]"),
        ]);
        const srcRows = srcRowsRes.recordset || [];
        const toplamKaynakPara = srcRows.length;
        const tgtColMap = new Map();
        for (const c of tgtColsRes.recordset || []) {
            tgtColMap.set(String(c.name).toUpperCase(), {
                name: String(c.name),
                sysType: String(c.sys_type || "").toLowerCase(),
                isIdentity: Boolean(c.is_identity),
            });
        }
        const tgtHasIdentity = Array.from(tgtColMap.values()).some((c) => c.isIdentity);
        const commonCols = (srcColsRes.recordset || [])
            .map((c) => String(c.name))
            .filter((name) => tgtColMap.has(name.toUpperCase()));
        if (commonCols.length === 0) {
            throw ApiError.internal("Kaynak ve hedef TODVZ_PARA tablolarında ortak kolon bulunamadı.");
        }
        const existingIds = new Set((tgtExistingRes.recordset || []).map((r) => Number(r.PARA_ID)).filter((n) => Number.isFinite(n)));
        const existingKods = new Set((tgtExistingRes.recordset || []).map((r) => String(r.KOD || "").trim().toUpperCase()).filter(Boolean));
        const nonIdCols = commonCols.filter((c) => c.toUpperCase() !== "PARA_ID");
        const bindRowParams = (req, row, cols) => {
            cols.forEach((col, i) => {
                const val = row[col];
                const meta = tgtColMap.get(col.toUpperCase());
                const sysType = meta?.sysType || "";
                if (val === null || val === undefined) {
                    if (sysType === "image" || sysType === "varbinary" || sysType === "binary") {
                        req.input(`p${i}`, sql.VarBinary(sql.MAX), null);
                    }
                    else {
                        req.input(`p${i}`, null);
                    }
                }
                else if (Buffer.isBuffer(val)) {
                    req.input(`p${i}`, sql.VarBinary(sql.MAX), val);
                }
                else {
                    req.input(`p${i}`, val);
                }
            });
        };
        const tx = new sql.Transaction(targetPool);
        await tx.begin();
        let aktarilanSayisi = 0;
        try {
            const colList = commonCols.map((c) => `[${c}]`).join(", ");
            const paramList = commonCols.map((_, i) => `@p${i}`).join(", ");
            const nonIdColList = nonIdCols.map((c) => `[${c}]`).join(", ");
            const nonIdParamList = nonIdCols.map((_, i) => `@p${i}`).join(", ");
            // 1. Tur: Aynı PARA_ID ve KOD ile eksik tüm paraları kopyala
            const pass1Rows = srcRows.filter((r) => {
                const pid = Number(r.PARA_ID);
                const kod = String(r.KOD || "").trim().toUpperCase();
                return !existingIds.has(pid) && (!kod || !existingKods.has(kod));
            });
            for (const row of pass1Rows) {
                const req = new sql.Request(tx);
                bindRowParams(req, row, commonCols);
                await req.query(`
          ${tgtHasIdentity ? "SET IDENTITY_INSERT [dbo].[TODVZ_PARA] ON;" : ""}
          INSERT INTO [dbo].[TODVZ_PARA] (${colList}) VALUES (${paramList});
          ${tgtHasIdentity ? "SET IDENTITY_INSERT [dbo].[TODVZ_PARA] OFF;" : ""}
        `);
                aktarilanSayisi++;
                const pid = Number(row.PARA_ID);
                const kod = String(row.KOD || "").trim().toUpperCase();
                if (Number.isFinite(pid))
                    existingIds.add(pid);
                if (kod)
                    existingKods.add(kod);
            }
            // 2. Tur: Hedefte farklı para birimi aynı PARA_ID'yi kullanıyorsa bile KOD bazında eksik kalanları ekle
            if (nonIdCols.length > 0) {
                const pass2Rows = srcRows.filter((r) => {
                    const kod = String(r.KOD || "").trim().toUpperCase();
                    return Boolean(kod) && !existingKods.has(kod);
                });
                for (const row of pass2Rows) {
                    const req = new sql.Request(tx);
                    bindRowParams(req, row, nonIdCols);
                    await req.query(`INSERT INTO [dbo].[TODVZ_PARA] (${nonIdColList}) VALUES (${nonIdParamList});`);
                    aktarilanSayisi++;
                    const kod = String(row.KOD || "").trim().toUpperCase();
                    if (kod)
                        existingKods.add(kod);
                }
            }
            await tx.commit();
            return {
                hedefVeritabani: targetDb,
                aktarilanSayisi,
                toplamKaynakPara,
                message: aktarilanSayisi > 0
                    ? `${aktarilanSayisi} adet para birimi aynı ID ve kodlar ile '${targetDb}' veritabanına kopyalandı.`
                    : `Tüm para birimleri '${targetDb}' veritabanında zaten mevcut.`,
            };
        }
        catch (err) {
            await tx.rollback().catch(() => undefined);
            logger.error("Para birimleri aktarım hatası:", err);
            throw ApiError.internal(`Para birimleri hedef veritabanına aktarılamadı: ${err?.message || err}`);
        }
    }
}

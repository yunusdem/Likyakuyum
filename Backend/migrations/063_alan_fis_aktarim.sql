-- ====================================================================================
-- Migration: 063_alan_fis_aktarim.sql
-- Tanım: Alan geçişinde fiş aktarımı (docs/ALAN_FIS_AKTARIM.md).
--   LKY_FIS_AKTARIM        : kaynak alanda (A) her belgenin hedef alana (R) aktarım durumu
--   LKY_FIS_AKTARIM_GELEN  : hedef alanda (R) başka alandan gelen kopyalar (kaynak alan, tür, kaynak id → kopya id)
--   TODVZ_FIS / TODVZ_SARRAF_FISI GUID dizini (döviz / sarraf kopyası A'nın GUID'iyle tanınır)
--   TODVZ_TANIM.FISLERI_AKTARILACAK_ALAN (eski programın "fişleri bu alandan aktar" işareti; yön kuralı)
-- Her alanın veritabanına çalışır; A ve R aynı tabloları taşır.
-- ====================================================================================

IF OBJECT_ID('dbo.LKY_FIS_AKTARIM', 'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[LKY_FIS_AKTARIM] (
        [ID]         INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_LKY_FIS_AKTARIM PRIMARY KEY,
        [TUR]        VARCHAR(20)    NOT NULL,   -- DOVIZ, SARRAF, FATURA, KASA, VEZNE_TRANSFER, CARI_HAREKET, CARI_DEKONT, BANKA ...
        [KAYNAK_ID]  INT            NOT NULL,   -- bu alandaki belge id'si
        [HEDEF_DB]   NVARCHAR(128)  NOT NULL,   -- aktarıldığı alanın veritabanı
        [HEDEF_ID]   INT            NULL,       -- hedef alandaki kopyanın id'si
        [DURUM]      TINYINT        NOT NULL,   -- 0 işleniyor, 1 aktarıldı, 2 uyarı (yeniden denenir), 3 onay bekliyor (kilit / numara)
        [NEDEN]      NVARCHAR(400)  NULL,
        [DENEME]     INT            NOT NULL CONSTRAINT DF_LKY_FIS_AKTARIM_DENEME DEFAULT (0),
        [ELLE]       BIT            NOT NULL CONSTRAINT DF_LKY_FIS_AKTARIM_ELLE DEFAULT (0),
        [TARIH]      DATETIME       NOT NULL CONSTRAINT DF_LKY_FIS_AKTARIM_TARIH DEFAULT (GETDATE())
    );
    CREATE UNIQUE INDEX UX_LKY_FIS_AKTARIM ON [dbo].[LKY_FIS_AKTARIM] ([TUR], [KAYNAK_ID], [HEDEF_DB]);
    CREATE INDEX IX_LKY_FIS_AKTARIM_DURUM ON [dbo].[LKY_FIS_AKTARIM] ([HEDEF_DB], [TUR], [DURUM]) INCLUDE ([KAYNAK_ID], [TARIH]);
END
GO

IF OBJECT_ID('dbo.LKY_FIS_AKTARIM_GELEN', 'U') IS NULL
BEGIN
    CREATE TABLE [dbo].[LKY_FIS_AKTARIM_GELEN] (
        [ID]         INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_LKY_FIS_AKTARIM_GELEN PRIMARY KEY,
        [KAYNAK_DB]  NVARCHAR(128)  NOT NULL,
        [TUR]        VARCHAR(20)    NOT NULL,
        [KAYNAK_ID]  INT            NOT NULL,
        [HEDEF_ID]   INT            NOT NULL,   -- bu alandaki kopyanın id'si
        [TARIH]      DATETIME       NOT NULL CONSTRAINT DF_LKY_FIS_AKTARIM_GELEN_TARIH DEFAULT (GETDATE())
    );
    CREATE UNIQUE INDEX UX_LKY_FIS_AKTARIM_GELEN ON [dbo].[LKY_FIS_AKTARIM_GELEN] ([KAYNAK_DB], [TUR], [KAYNAK_ID]);
    CREATE INDEX IX_LKY_FIS_AKTARIM_GELEN_HEDEF ON [dbo].[LKY_FIS_AKTARIM_GELEN] ([TUR], [HEDEF_ID]);
END
GO

IF COL_LENGTH('dbo.TODVZ_FIS', 'GUID') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.TODVZ_FIS') AND name = 'IX_TODVZ_FIS_GUID')
    CREATE INDEX IX_TODVZ_FIS_GUID ON [dbo].[TODVZ_FIS] ([GUID]);
GO

IF OBJECT_ID('dbo.TODVZ_SARRAF_FISI', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'GUID') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.indexes WHERE object_id = OBJECT_ID('dbo.TODVZ_SARRAF_FISI') AND name = 'IX_TODVZ_SARRAF_FISI_GUID')
    CREATE INDEX IX_TODVZ_SARRAF_FISI_GUID ON [dbo].[TODVZ_SARRAF_FISI] ([GUID]);
GO

IF OBJECT_ID('dbo.TODVZ_TANIM', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_TANIM', 'FISLERI_AKTARILACAK_ALAN') IS NULL
    ALTER TABLE [dbo].[TODVZ_TANIM] ADD [FISLERI_AKTARILACAK_ALAN] BIT NULL;
GO

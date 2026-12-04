-- Migration 056: Sarraf / Perakende / Ticari fişine iptal işareti (04.12.2026)
--
-- Kuyum ve Ticari fişi bugüne kadar yalnız kalıcı siliniyordu. GİB'e gönderilmiş e-Arşiv'in iptali için fiş silinmez, iptal
-- işaretli kalır; vezne / stok / cari etkisi geri alınır, satırlar iz olarak durur (docs/EBELGE_IPTAL_YOL_HARITASI.md K8, K22).
-- E_BELGE_DURUMU iptal işareti olarak kullanılamaz: e-Belge kuyruğu her sonuçta onu 1 / 0 diye yeniden yazar (KB1).
--   IPTAL          1 = fiş iptal edildi (raporlar dışlar)
--   IPTAL_TARIHI   iptal anı (sunucu saati)
--   IPTAL_EDEN_ID  iptal eden kullanıcı
-- Uygulama aynı kolonları ilk kullanımda da ekler (sarrafFisSql.ensureSchema, perakendeSql.ensureTablesAndProcedures).
IF OBJECT_ID('dbo.TODVZ_SARRAF_FISI', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'IPTAL') IS NULL
    ALTER TABLE [dbo].[TODVZ_SARRAF_FISI] ADD [IPTAL] BIT NOT NULL CONSTRAINT DF_TODVZ_SARRAF_FISI_IPTAL DEFAULT (0);
IF OBJECT_ID('dbo.TODVZ_SARRAF_FISI', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'IPTAL_TARIHI') IS NULL
    ALTER TABLE [dbo].[TODVZ_SARRAF_FISI] ADD [IPTAL_TARIHI] DATETIME NULL;
IF OBJECT_ID('dbo.TODVZ_SARRAF_FISI', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_SARRAF_FISI', 'IPTAL_EDEN_ID') IS NULL
    ALTER TABLE [dbo].[TODVZ_SARRAF_FISI] ADD [IPTAL_EDEN_ID] INT NULL;

IF OBJECT_ID('dbo.TODVZ_FATURA', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_FATURA', 'IPTAL') IS NULL
    ALTER TABLE [dbo].[TODVZ_FATURA] ADD [IPTAL] BIT NOT NULL CONSTRAINT DF_TODVZ_FATURA_IPTAL DEFAULT (0);
IF OBJECT_ID('dbo.TODVZ_FATURA', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_FATURA', 'IPTAL_TARIHI') IS NULL
    ALTER TABLE [dbo].[TODVZ_FATURA] ADD [IPTAL_TARIHI] DATETIME NULL;
IF OBJECT_ID('dbo.TODVZ_FATURA', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_FATURA', 'IPTAL_EDEN_ID') IS NULL
    ALTER TABLE [dbo].[TODVZ_FATURA] ADD [IPTAL_EDEN_ID] INT NULL;
GO

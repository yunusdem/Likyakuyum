-- ====================================================================================
-- Migration: 060_eski_program_2026_kolonlari.sql
-- Tanım: Eski masaüstü programın 2026.05.23 sürümünün eklediği, bizde karşılığı olmayan kolonlar
--        (docs/VERITABANI_TASIMA_YOL_HARITASI.md §15). Veri aktarımı bu sürümün yedeğini birebir taşıyabilsin diye
--        aynı tiple, boş olabilir eklenir; uygulama bu kolonları okumaz / yazmaz.
--        Farklı adla karşılığı olanlar göç değil aktarım kuralıdır: E_BELGE_PORTAL_ADRESI → E_FATURA_PORTAL_ADRESI,
--        PARA.BAGLI_PARA_ID → BAGLI_PARA_KODU.
-- ====================================================================================

-- Döviz fişi satırı: satırın fiyatı ve fiyatın para birimi
IF COL_LENGTH('dbo.TODVZ_FIS_SATIRI', 'FIYAT') IS NULL
    ALTER TABLE dbo.TODVZ_FIS_SATIRI ADD [FIYAT] FLOAT NULL;
GO
IF COL_LENGTH('dbo.TODVZ_FIS_SATIRI', 'FIYAT_PARA_ID') IS NULL
    ALTER TABLE dbo.TODVZ_FIS_SATIRI ADD [FIYAT_PARA_ID] INT NULL;
GO

-- Para / ürün kartı: alış ve satış fiyatı
IF COL_LENGTH('dbo.TODVZ_PARA', 'ALIS_FIYATI') IS NULL
    ALTER TABLE dbo.TODVZ_PARA ADD [ALIS_FIYATI] FLOAT NULL;
GO
IF COL_LENGTH('dbo.TODVZ_PARA', 'SATIS_FIYATI') IS NULL
    ALTER TABLE dbo.TODVZ_PARA ADD [SATIS_FIYATI] FLOAT NULL;
GO

-- Firma tanımı: e-Belge görüntüleme adresi, ekrandaki para sayısı, eski programın iskele sorgusu, KDV özel matrah kodu / adı
IF COL_LENGTH('dbo.TODVZ_TANIM', 'E_BELGE_GORUNTULEME_ADRESI') IS NULL
    ALTER TABLE dbo.TODVZ_TANIM ADD [E_BELGE_GORUNTULEME_ADRESI] VARCHAR(200) NULL;
GO
IF COL_LENGTH('dbo.TODVZ_TANIM', 'EKRANDAKI_PARA_SAYISI') IS NULL
    ALTER TABLE dbo.TODVZ_TANIM ADD [EKRANDAKI_PARA_SAYISI] INT NULL;
GO
IF COL_LENGTH('dbo.TODVZ_TANIM', 'ISKELELER_SQL') IS NULL
    ALTER TABLE dbo.TODVZ_TANIM ADD [ISKELELER_SQL] NVARCHAR(MAX) NULL;
GO
IF COL_LENGTH('dbo.TODVZ_TANIM', 'E_FATURA_KDV_OZEL_MATRAH_KODU') IS NULL
    ALTER TABLE dbo.TODVZ_TANIM ADD [E_FATURA_KDV_OZEL_MATRAH_KODU] CHAR(20) NULL;
GO
IF COL_LENGTH('dbo.TODVZ_TANIM', 'E_FATURA_KDV_OZEL_MATRAH_ADI') IS NULL
    ALTER TABLE dbo.TODVZ_TANIM ADD [E_FATURA_KDV_OZEL_MATRAH_ADI] VARCHAR(200) NULL;
GO

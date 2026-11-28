-- ============================================================================
-- Migration: 053_tek_oturum_fis_dizayn.sql
-- Tanım (docs/FIS_DIZAYN_MASA_OTURUM_ALAN_YOL_HARITASI.md, 28.11.2026):
--   1. Tek oturum (TO1): kurulumda (exe) kullanıcı kartına son girişin oturum kimliği (TODVZ_KULLANICI.OTURUM_KIMLIGI);
--      garson kartına son girişin jeton kimliği (TODVZ_ADISYON_GARSON.OTURUM_JTI). Aynı kullanıcı başka yerden girince
--      kart değişir, eski jeton bir sonraki isteğinde düşer. Bulutta oturum kaydı merkezde (ADM_OTURUM) tutulur.
--   2. Fiş dizaynı (FD3, FD6): kullanıcı kartında döviz / sarraf fişinin baskı dizaynı.
--      NULL = istatistiğe göre (İstatistik Kodu kartındaki Fiş Dizayn Tipi), 0–3 = o dizayn, 9 = yazdırırken son seçilen.
-- Tekrar çalıştırılabilir (Idempotent), veri koruyucu göç dosyası.
-- ============================================================================

-- 1. Kurulum tek oturumu: kullanıcı kartında oturum kimliği
IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'OTURUM_KIMLIGI') IS NULL
BEGIN
	ALTER TABLE dbo.TODVZ_KULLANICI ADD [OTURUM_KIMLIGI] VARCHAR(36) NULL;
END;
GO

-- 2. Garson tek oturumu: garson kartında son jeton kimliği (tablo Restorant kurulmuşsa vardır)
IF OBJECT_ID('dbo.TODVZ_ADISYON_GARSON', 'U') IS NOT NULL AND COL_LENGTH('dbo.TODVZ_ADISYON_GARSON', 'OTURUM_JTI') IS NULL
BEGIN
	ALTER TABLE dbo.TODVZ_ADISYON_GARSON ADD [OTURUM_JTI] VARCHAR(32) NULL;
END;
GO

-- 3. Kullanıcı kartında fiş dizaynı (döviz / sarraf)
IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'DOVIZ_FIS_DIZAYN') IS NULL
BEGIN
	ALTER TABLE dbo.TODVZ_KULLANICI ADD [DOVIZ_FIS_DIZAYN] TINYINT NULL;
END;
GO

IF COL_LENGTH('dbo.TODVZ_KULLANICI', 'SARRAF_FIS_DIZAYN') IS NULL
BEGIN
	ALTER TABLE dbo.TODVZ_KULLANICI ADD [SARRAF_FIS_DIZAYN] TINYINT NULL;
END;
GO
